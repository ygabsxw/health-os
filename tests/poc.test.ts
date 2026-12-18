import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { deflateRawSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import { Encoder, Profile } from "@garmin/fitsdk";
import { expect, test, vi } from "vitest";
import { receiver, validate } from "../scripts/poc/apple.ts";
import { benchmark } from "../scripts/poc/db.ts";
import { decodeFitFile, inspect, xml } from "../scripts/poc/files.ts";
import {
	GarminDiagnostic,
	presence,
	probe,
	routes,
} from "../scripts/poc/garmin.ts";
import scheduler, { budget } from "../scripts/poc/schedule.ts";
import { fetchEndpoint } from "../src/integrations/garmin.ts";
import { decodeFitHeartRate } from "../src/integrations/garmin-fit.ts";

const fixture = "tests/fixtures/shortcut.synthetic.json";
const health = `<!DOCTYPE HealthData [<!ELEMENT HealthData ANY>]>
<HealthData><Record type="HKQuantityTypeIdentifierHeartRateVariabilitySDNN" unit="ms" value="42" sourceName="synthetic-only" startDate="2000-01-01 12:00:00 -0300" endDate="2000-01-01 12:00:00 -0300"/><Record type="HKQuantityTypeIdentifierHeartRate"/><Workout/></HealthData>`;
const stream = (s: string) => Readable.from([Buffer.from(s)]);
test("Garmin probe handles a synthetic plain-text token without exposing it", async () => {
	const fakeToken = "c3ludGhldGlj.dGVzdA.c2ln";
	const fetchMock = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValueOnce(
			new Response(fakeToken, {
				status: 200,
				headers: { "content-type": "text/plain" },
			}),
		)
		.mockResolvedValueOnce(
			new Response(JSON.stringify({ hrvSummary: { lastNightAvg: 42 } }), {
				status: 200,
				headers: { "content-type": "application/json" },
			}),
		);
	try {
		const result = await probe("2000-01-01", "hrv", "synthetic-key");
		expect(result).toMatchObject({
			tokenStatus: 200,
			status: 200,
			success: true,
			fields: { "hrvSummary.lastNightAvg": "number" },
		});
		expect(JSON.stringify(result)).not.toContain(fakeToken);
		expect(fetchMock.mock.calls[0]?.[1]?.redirect).toBe("manual");
		expect(fetchMock.mock.calls[1]?.[1]?.redirect).toBe("manual");
		expect(fetchMock.mock.calls[1]?.[1]?.headers).toMatchObject({
			Authorization: `Bearer ${fakeToken}`,
			Accept: "*/*",
		});
	} finally {
		fetchMock.mockRestore();
	}
});
test("Garmin probe rejects HTTP redirects without following them", async () => {
	const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
		new Response(null, {
			status: 302,
			headers: { location: "https://evil.example" },
		}),
	);
	try {
		await expect(probe("2000-01-01", "hrv", "synthetic-key")).rejects.toSatisfy(
			(error: unknown) =>
				error instanceof GarminDiagnostic &&
				error.stage === "token" &&
				error.reason === "unexpected_redirect" &&
				error.status === 302,
		);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	} finally {
		fetchMock.mockRestore();
	}
});
test("Garmin client handles HTTP 204 as an empty non-error response", async () => {
	const fetchMock = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValueOnce(new Response(null, { status: 204 }));
	try {
		const res = await fetchEndpoint("2026-12-16", "sleep", "fake.jwt.token");
		expect(res.response).toEqual({
			status: 204,
			empty: true,
			retryAfter: false,
			retryHeader: null,
			data: undefined,
		});
	} finally {
		fetchMock.mockRestore();
	}
});
test("Garmin uses fixed paths and calendar dates, no outbound requests on invalid input", async () => {
	expect(Object.keys(routes("2024-02-29"))).toHaveLength(9);
	expect(() => routes("2023-02-29")).toThrow();
	await expect(
		probe("2000-01-01", "https://invalid.example", "synthetic"),
	).rejects.toThrow();
	await expect(probe("2000-01-01", "hrv", "\n")).rejects.toThrow();
});
test("generic field inspection never prints values or unknown keys", () => {
	const obj = { a: [{ b: 0, c: "private" }], d: null };
	expect(presence(obj, "a.b")).toBe("number");
	expect(presence(obj, "d")).toBe("null");
	expect(presence(obj, "e")).toBe("absent");
	expect(presence(obj, "a.c")).toBe("string");
	expect(presence([], "field")).toBe("empty");
});
test("loopback POST rejects unauthorized, oversized, unknown and changed payloads and deduplicates replays", async () => {
	expect(await validate(fixture)).toEqual({ synthetic: true, valid: true });
	const body = await readFile(fixture, "utf8");
	const auth = `Bearer ${randomBytes(32).toString("hex")}`;
	const server = receiver(
		createHash("sha256").update(auth).digest(),
		Date.now() + 60000,
	);
	server.listen(0, "127.0.0.1");
	try {
		await once(server, "listening");
		const address = server.address();
		if (!address || typeof address === "string") throw Error();
		const send = (payload: string, authorization = auth) =>
			fetch(`http://127.0.0.1:${address.port}/api/ingest/apple-health`, {
				method: "POST",
				body: payload,
				headers: { authorization, "Content-Type": "application/json" },
			});
		expect((await send(body, "")).status).toBe(401);
		expect((await send("a".repeat(4097))).status).toBe(413);
		expect((await send(body.replace("80", "81"))).status).toBe(400);
		expect(
			(await send(JSON.stringify({ ...JSON.parse(body), extra: 1 }))).status,
		).toBe(400);
		expect(await (await send(body)).json()).toMatchObject({
			accepted: 1,
			duplicates: 0,
		});
		expect(await (await send(body)).json()).toMatchObject({
			accepted: 0,
			duplicates: 1,
		});
	} finally {
		server.close();
		server.closeAllConnections();
	}
});
test("XML streaming counts missing data separately from zero and redacts values", async () => {
	const r = await xml(
		Readable.from([
			Buffer.from(health.slice(0, 60)),
			Buffer.from(health.slice(60)),
		]),
	);
	expect(r).toMatchObject({
		counts: { hrvSDNN: 1, heartRate: 1, workouts: 1 },
		units: ["hrvSDNN:ms"],
		missingInterval: 2,
		missingValue: 1,
		missingSource: 2,
	});
	expect(JSON.stringify(r)).not.toContain("synthetic-only");
});
test.each([
	'<!DOCTYPE HealthData [<!ENTITY leak SYSTEM "file:///nonexistent">]><HealthData/>',
	"<a/>",
	"<HealthData>",
	`<HealthData>${"<x>".repeat(49)}`,
])("XML refuses unsafe or malformed input %#", async (input) => {
	await expect(xml(stream(input))).rejects.toThrow();
});
test("official FIT SDK round trip and CRC rejection on synthetic records", () => {
	const encoder = new Encoder();
	const timestamp = new Date("2000-01-01T00:00:00Z");
	const meta = {
		type: "activity",
		manufacturer: "development",
		product: 1,
		timeCreated: timestamp,
	};
	const record = { timestamp, heartRate: 80 };
	const { FILE_ID, RECORD } = Profile.MesgNum;
	if (FILE_ID === undefined || RECORD === undefined) throw Error();
	encoder.onMesg(FILE_ID, { mesgNum: FILE_ID, ...meta });
	encoder.onMesg(RECORD, { mesgNum: RECORD, ...record });
	const next = { ...record, timestamp: new Date(timestamp.getTime() + 5000) };
	encoder.onMesg(RECORD, { mesgNum: RECORD, ...next });
	const bytes = encoder.close();
	expect(decodeFitFile(bytes)).toEqual({
		format: "fit",
		records: 2,
		medianIntervalSeconds: 5,
		nonIncreasing: 0,
		timestamp: true,
		heartRate: true,
		gps: false,
	});
	bytes[bytes.length - 1] = (bytes.at(-1) ?? 0) ^ 1;
	expect(() => decodeFitFile(bytes)).toThrow();
});
function buildDeflateZip(name: string, content: Uint8Array) {
	const nameBytes = Buffer.from(name, "utf8");
	const compressed = deflateRawSync(content);
	const lfh = Buffer.alloc(30 + nameBytes.length);
	lfh.writeUInt32LE(0x04034b50, 0);
	lfh.writeUInt16LE(20, 4);
	lfh.writeUInt16LE(8, 8);
	lfh.writeUInt32LE(compressed.length, 18);
	lfh.writeUInt32LE(content.length, 22);
	lfh.writeUInt16LE(nameBytes.length, 26);
	nameBytes.copy(lfh, 30);

	const cd = Buffer.alloc(46 + nameBytes.length);
	cd.writeUInt32LE(0x02014b50, 0);
	cd.writeUInt16LE(20, 4);
	cd.writeUInt16LE(20, 6);
	cd.writeUInt16LE(8, 10);
	cd.writeUInt32LE(compressed.length, 20);
	cd.writeUInt32LE(content.length, 24);
	cd.writeUInt16LE(nameBytes.length, 28);
	cd.writeUInt32LE(0, 42);
	nameBytes.copy(cd, 46);

	const cdOffset = lfh.length + compressed.length;
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(1, 8);
	eocd.writeUInt16LE(1, 10);
	eocd.writeUInt32LE(cd.length, 12);
	eocd.writeUInt32LE(cdOffset, 16);

	return new Uint8Array(Buffer.concat([lfh, compressed, cd, eocd]));
}
test("Workers FIT/ZIP decoder extracts heart rate series from raw FIT and deflated ZIP", async () => {
	const encoder = new Encoder();
	const start = new Date("2026-12-17T10:00:00Z");
	const { FILE_ID, RECORD } = Profile.MesgNum;
	if (FILE_ID === undefined || RECORD === undefined) throw Error();
	const meta = {
		type: "activity",
		manufacturer: "development",
		product: 1,
		timeCreated: start,
	};
	encoder.onMesg(FILE_ID, { mesgNum: FILE_ID, ...meta });
	for (const [sec, hr] of [
		[0, 125],
		[10, 145],
		[20, 162],
	] as const) {
		const rec = {
			timestamp: new Date(start.getTime() + sec * 1000),
			heartRate: hr,
		};
		encoder.onMesg(RECORD, { mesgNum: RECORD, ...rec });
	}
	const fitBytes = encoder.close();
	const expected = {
		durationSeconds: 20,
		maxHrObserved: 162,
		samples: [
			{ second: 0, bpm: 125 },
			{ second: 10, bpm: 145 },
			{ second: 20, bpm: 162 },
		],
	};
	expect(await decodeFitHeartRate(fitBytes)).toEqual(expected);
	expect(
		await decodeFitHeartRate(buildDeflateZip("12345_ACTIVITY.fit", fitBytes)),
	).toEqual(expected);
	expect(
		await decodeFitHeartRate(buildDeflateZip("../evil.fit", fitBytes)),
	).toBeNull();
});
test("ZIP streaming, duplicate content, traversal and compression limit", async () => {
	const dir = await mkdtemp(join(tmpdir(), "synthetic-"));
	try {
		await writeFile(join(dir, "export.xml"), health);
		for (const name of ["a.gpx", "b.gpx"])
			await writeFile(join(dir, name), '<gpx><trkpt lat="0" lon="0"/></gpx>');
		const archive = join(dir, "test.zip");
		execFileSync("zip", ["-q", archive, "export.xml", "a.gpx", "b.gpx"], {
			cwd: dir,
		});
		expect(await inspect(archive)).toMatchObject({
			duplicates: 1,
			files: [
				{ format: "health" },
				{ format: "gpx", counts: { routePoints: 1 } },
			],
		});
		const modified = Buffer.from(
			(await readFile(archive))
				.toString("latin1")
				.replaceAll("export.xml", "../bad.xml"),
			"latin1",
		);
		await writeFile(join(dir, "bad.zip"), modified);
		await expect(inspect(join(dir, "bad.zip"))).rejects.toThrow();
		await writeFile(
			join(dir, "export.xml"),
			`<HealthData>${" ".repeat(100000)}</HealthData>`,
		);
		execFileSync("zip", ["-q", "ratio.zip", "export.xml"], { cwd: dir });
		await expect(inspect(join(dir, "ratio.zip"))).rejects.toThrow();
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
test("synthetic trigger accepts only matching ingress and schedule, replay is side-effect free", async () => {
	const event = {
		version: 1,
		invocation_id: "synthetic",
		trigger: { type: "schedule", name: "health-os-synthetic" },
		data: { scheduled_at: "2000-01-01T00:00:00Z" },
	};
	const call = (id: string) =>
		scheduler.fetch(
			new Request("https://synthetic.invalid/", {
				method: "POST",
				headers: { "X-Neon-Trigger-Invocation-Id": id },
				body: JSON.stringify(event),
			}),
		);
	expect((await call("")).status).toBe(401);
	expect((await call("other")).status).toBe(400);
	expect((await call("synthetic")).status).toBe(204);
	expect((await call("synthetic")).status).toBe(204);
	expect(budget(24).runs).toBe(744);
});
test("portable SQL runs and rolls back", async () => {
	const db = new PGlite();
	try {
		const results = await db.exec(
			await readFile("scripts/poc/storage.sql", "utf8"),
		);
		expect(results.at(-2)?.rows[0]).toMatchObject({ samples: 86400 });
		expect(
			(
				await db.query(
					"SELECT to_regclass('pg_temp.poc_samples') AS table_name",
				)
			).rows[0],
		).toEqual({ table_name: null });
	} finally {
		await db.close();
	}
}, 30000);
test("synthetic storage, tenant isolation and restored rows", async () => {
	const r = await benchmark();
	expect(r).toMatchObject({ rls: true, restore: true, samples: 86400 });
	expect(r.total).toBeGreaterThan(r.indexes);
	expect(r.forecast[2]?.annualMB).toBeGreaterThan(1000);
}, 30000);

test("expired token is denied even with the correct digest", async () => {
	const auth = `Bearer ${randomBytes(32).toString("hex")}`;
	const server = receiver(
		createHash("sha256").update(auth).digest(),
		Date.now() - 1,
	);
	server.listen(0, "127.0.0.1");
	try {
		await once(server, "listening");
		const addr = server.address();
		if (!addr || typeof addr === "string") throw Error();
		const res = await fetch(
			`http://127.0.0.1:${addr.port}/api/ingest/apple-health`,
			{
				method: "POST",
				headers: { authorization: auth, "Content-Type": "application/json" },
				body: await readFile(fixture, "utf8"),
			},
		);
		expect(res.status).toBe(401);
	} finally {
		server.close();
		server.closeAllConnections();
	}
});
