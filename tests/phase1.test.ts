import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { Encoder, Profile } from "@garmin/fitsdk";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	expect,
	test,
	vi,
} from "vitest";
import { backup, decrypt, restore } from "../scripts/backup.ts";
import { connection, type Database, type Query } from "../src/db/connection.ts";
import { getStatus, ingest } from "../src/server/api.ts";
import { syncGarminBatch } from "../src/server/garmin.ts";
import {
	authorize,
	limiter,
	rotate,
	sha,
	trustedOrigin,
} from "../src/server/security.ts";
import { runGarminUiSync, runScheduledGarminSync } from "../src/server/sync.ts";
import { apple } from "../src/validation/batches.ts";

const owner = randomUUID(),
	other = randomUUID();
const sql = await readFile("migrations/001_foundation.sql", "utf8");
const fixture = JSON.parse(
	await readFile("tests/fixtures/shortcut.synthetic.json", "utf8"),
);
const pg = new PGlite();
function adapter(db: PGlite, admin = false): Database {
	return (id, work) =>
		db.transaction(async (tx) => {
			if (!admin) await tx.query("SET LOCAL ROLE health_app");
			await tx.query("SET LOCAL TIME ZONE 'UTC'");
			await tx.query("SELECT set_config('health.owner',$1,true)", [id]);
			const query: Query = async <T>(sql: string, params?: unknown[]) =>
				(await tx.query<T>(sql, params)).rows;
			return work(query);
		});
}
const db = adapter(pg),
	admin = adapter(pg, true);
let token: string, garmin: string;
beforeAll(async () => {
	await pg.exec(sql);
	token = await admin(owner, (q) => rotate(q, owner, "apple"));
	garmin = await admin(owner, (q) => rotate(q, owner, "garmin"));
}, 30000);
beforeEach(() => {
	vi.stubEnv("ENABLE_NEON_DB", "false");
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});
afterAll(async () => {
	await pg.close();
});
function send(
	data: unknown,
	key = token,
	scope: "apple" | "garmin" = "apple",
	headers = {},
) {
	return ingest(
		new Request("http://localhost", {
			method: "POST",
			body: JSON.stringify(data),
			headers: {
				"content-type": "application/json",
				authorization: `Bearer ${key}`,
				...headers,
			},
		}),
		scope,
		db,
		() => owner,
	);
}
test("session, origin, rate and DB configuration fail closed", async () => {
	expect(authorize({ user: { id: owner } }, owner)).toBe(owner);
	expect(authorize({ user: { id: other } }, owner)).toBeNull();
	expect(authorize(null, undefined)).toBeNull();
	expect(trustedOrigin(null)).toBe(false);
	expect(trustedOrigin("https://evil.example", "https://private.example")).toBe(
		false,
	);
	expect(trustedOrigin("http://localhost:3000", "http://localhost:3000")).toBe(
		true,
	);
	const limit = limiter(1);
	limit();
	expect(limit).toThrow();
	expect(() => connection("postgres://admin:test@localhost/test")).toThrow();
	expect(() =>
		connection("postgres://health_app:test@evil.example/test"),
	).toThrow();
	vi.stubEnv("ENABLE_NEON_DB", "false");
	expect(() =>
		connection("postgres://health_app:test@synthetic.neon.tech/test"),
	).toThrow();
	vi.stubEnv("ENABLE_NEON_DB", "true");
	expect(
		connection(
			"postgres://health_app:test@synthetic.neon.tech/test?sslmode=disable",
		).ssl,
	).toEqual({ rejectUnauthorized: true });
	expect((await getStatus(db, async () => null)).status).toBe(401);
});
test("scope, expiration, revocation, invalid and oversized requests", async () => {
	expect((await send(fixture, "")).status).toBe(401);
	expect((await send(fixture, garmin)).status).toBe(401);
	await admin(owner, (q) =>
		q("UPDATE health.tokens SET revoked_at=now() WHERE scope='apple'"),
	);
	const expired = randomBytes(32).toString("hex");
	await admin(owner, (q) =>
		q(
			"INSERT INTO health.tokens(owner_id,scope,digest,created_at,expires_at) VALUES($1,'apple',$2,now()-interval '2 days',now()-interval '1 day')",
			[owner, sha(expired)],
		),
	);
	expect((await send(fixture, expired)).status).toBe(401);
	const old = token;
	token = await admin(owner, (q) => rotate(q, owner, "apple"));
	expect((await send(fixture, old)).status).toBe(401);
	expect(
		(await send(fixture, token, "apple", { origin: "https://evil.example" }))
			.status,
	).toBe(403);
	expect(
		(await send(fixture, token, "apple", { "content-type": "text/xml" }))
			.status,
	).toBe(415);
	expect((await send("x".repeat(131073))).status).toBe(413);
	expect((await send({ ...fixture, owner_id: other })).status).toBe(400);
	for (const bad of [
		{ unit: "ms" },
		{ value: null },
		{ value: 0 },
		{ start: "2030-12-31" },
		{ end: "1999-01-01T00:00:00Z" },
		{ metadata: { prompt: "ignore rules" } },
	]) {
		expect(
			apple.safeParse({
				...fixture,
				records: [{ ...fixture.records[0], ...bad }],
			}).success,
		).toBe(false);
	}
});
test("atomic batches, canonical replay, revisions, isolation and immutable originals", async () => {
	const a = await send(fixture);
	expect(a.status).toBe(200);
	expect(await a.json()).toMatchObject({ accepted: 1, duplicates: 0 });
	expect(await (await send(fixture)).json()).toMatchObject({
		accepted: 0,
		duplicates: 1,
	});
	expect(
		await (await send({ ...fixture, batchId: "different" })).json(),
	).toMatchObject({ accepted: 0, duplicates: 1 });
	const rec = { ...fixture.records[0], externalId: "demo-id" };
	expect((await send({ ...fixture, records: [rec] })).status).toBe(409);
	for (const value of [70, 74]) {
		expect(
			await (
				await send({
					...fixture,
					batchId: randomUUID(),
					records: [{ ...rec, value }],
				})
			).json(),
		).toMatchObject({ accepted: 1 });
	}
	expect(
		await db(owner, (q) =>
			q(
				"SELECT revision FROM health.raw_records WHERE external_id='demo-id' ORDER BY revision",
			),
		),
	).toEqual([{ revision: 1 }, { revision: 2 }]);
	expect(await db(other, (q) => q("SELECT * FROM health.samples"))).toEqual([]);
	expect(await db(other, (q) => q("SELECT * FROM health.tokens"))).toEqual([]);
	expect(await db(other, (q) => q("SELECT * FROM health.raw_records"))).toEqual(
		[],
	);
	expect(await db(other, (q) => q("SELECT * FROM health.sync_jobs"))).toEqual(
		[],
	);
	await expect(
		db(other, (q) =>
			q(
				"INSERT INTO health.sync_jobs(owner_id,id,provider,batch_id,digest,state,accepted,duplicates) VALUES ($1,$2,'apple','fake',$3,'done',0,0)",
				[owner, randomUUID(), sha("fake")],
			),
		),
	).rejects.toThrow();
	await expect(
		db(owner, (q) => q("DELETE FROM health.raw_records")),
	).rejects.toThrow();
	await expect(
		db(owner, (q) => q("UPDATE health.samples SET value=50")),
	).rejects.toThrow();
	await expect(
		db(owner, (q) => q("UPDATE health.tokens SET revoked_at=null")),
	).rejects.toThrow();
	const res = await getStatus(db, async () => owner);
	expect(res.headers.get("cache-control")).toContain("no-store");
	expect(await res.text()).not.toMatch(
		/demo-id|payload|token|heartRate|digest/,
	);
});
test("synthetic Garmin sleep, replay, missing values and upstream cooldown", async () => {
	const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
	const job = { batchId: randomUUID(), day, endpoint: "sleep" };
	const sendJob = (batchId = job.batchId) =>
		send({ ...job, batchId }, garmin, "garmin");
	const fetchMock = vi
		.spyOn(globalThis, "fetch")
		.mockRejectedValue(Error("unexpected"));
	vi.stubEnv("ENABLE_GARMIN", "false");
	expect((await sendJob()).status).toBe(503);
	expect(fetchMock).not.toHaveBeenCalled();
	vi.stubEnv("ENABLE_GARMIN", "true");
	vi.stubEnv("GARMIN_API_KEY", "synthetic");
	fetchMock
		.mockResolvedValueOnce(new Response("test.token.synthetic"))
		.mockResolvedValueOnce(
			Response.json({
				sleepTimeSeconds: 100,
				remSleepSeconds: null,
				deepSleepSeconds: 0,
			}),
		);
	expect((await sendJob()).status).toBe(200);
	expect((await sendJob()).status).toBe(200);
	expect(fetchMock).toHaveBeenCalledTimes(2);
	expect(
		await db(owner, (q) =>
			q("SELECT value FROM health.daily_metrics ORDER BY value"),
		),
	).toEqual([{ value: 0 }, { value: 100 }]);
	fetchMock.mockResolvedValueOnce(
		new Response("sensitive", {
			status: 429,
			headers: { "retry-after": "240" },
		}),
	);
	const res = await sendJob(randomUUID());
	expect(res.status).toBe(429);
	expect(await res.text()).not.toContain("sensitive");
	expect((await sendJob(randomUUID())).status).toBe(429);
	expect(fetchMock).toHaveBeenCalledTimes(3);
});
test("Garmin sync trims API key whitespace and returns 502 on upstream redirects", async () => {
	await admin(owner, (q) =>
		q("UPDATE health.sync_jobs SET retry_at=NULL WHERE provider='garmin'"),
	);
	const day = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
	vi.stubEnv("ENABLE_GARMIN", "true");
	vi.stubEnv("GARMIN_API_KEY", " synthetic-trimmed \n");
	const fetchMock = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValueOnce(new Response("test.token.synthetic"))
		.mockResolvedValueOnce(
			Response.json({
				sleepTimeSeconds: 200,
			}),
		)
		.mockResolvedValueOnce(
			new Response(null, {
				status: 302,
				headers: { location: "https://evil.example" },
			}),
		);
	const ok = await send(
		{ batchId: randomUUID(), day, endpoint: "sleep" },
		garmin,
		"garmin",
	);
	expect(ok.status).toBe(200);
	expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
		Authorization: "ApiKey synthetic-trimmed",
	});
	expect(fetchMock.mock.calls[0]?.[1]?.redirect).toBe("manual");
	const redirectBatch = randomUUID();
	const redirectRes = await send(
		{ batchId: redirectBatch, day, endpoint: "sleep" },
		garmin,
		"garmin",
	);
	expect(redirectRes.status).toBe(502);
	expect(await redirectRes.json()).toMatchObject({
		accepted: 0,
		duplicates: 0,
		rejected: 1,
	});
	expect(fetchMock).toHaveBeenCalledTimes(3);
	expect(
		await db(owner, (q) =>
			q(
				"SELECT state,error_code FROM health.sync_jobs WHERE provider='garmin' AND batch_id=$1",
				[redirectBatch],
			),
		),
	).toEqual([{ state: "failed", error_code: "upstream" }]);
});
test("Garmin single-endpoint 204 and restingHeartRate normalization", async () => {
	await admin(owner, (q) =>
		q("UPDATE health.sync_jobs SET retry_at=NULL WHERE provider='garmin'"),
	);
	const day = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
	vi.stubEnv("ENABLE_GARMIN", "true");
	vi.stubEnv("GARMIN_API_KEY", "synthetic");
	const fetchMock = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValueOnce(new Response("test.token.synthetic"))
		.mockResolvedValueOnce(new Response(null, { status: 204 }))
		.mockResolvedValueOnce(new Response("test.token.synthetic"))
		.mockResolvedValueOnce(
			Response.json({
				restingHeartRate: 54,
				avgWakingRespirationValue: 14,
				averageStressLevel: 25,
				lastSyncTimestampGMT: "2026-12-14T12:00:00.0",
			}),
		);
	const emptyRes = await send(
		{ batchId: randomUUID(), day, endpoint: "sleep" },
		garmin,
		"garmin",
	);
	expect(emptyRes.status).toBe(200);
	expect(await emptyRes.json()).toMatchObject({ accepted: 0, duplicates: 0 });
	const summaryRes = await send(
		{ batchId: randomUUID(), day, endpoint: "summary" },
		garmin,
		"garmin",
	);
	expect(summaryRes.status).toBe(200);
	expect(await summaryRes.json()).toMatchObject({ accepted: 1, duplicates: 0 });
	expect(
		await db(owner, (q) =>
			q(
				"SELECT metric,value,unit,local_day::text AS day FROM health.samples WHERE metric='restingHeartRate' AND local_day=$1",
				[day],
			),
		),
	).toEqual([
		{ metric: "restingHeartRate", value: 54, unit: "count/min", day },
	]);
	expect(fetchMock).toHaveBeenCalledTimes(4);
});
test("Garmin batch sync reuses token, deduplicates and stops on 429 cooldown", async () => {
	await admin(owner, (q) =>
		q("UPDATE health.sync_jobs SET retry_at=NULL WHERE provider='garmin'"),
	);
	vi.stubEnv("ENABLE_GARMIN", "true");
	vi.stubEnv("GARMIN_API_KEY", "synthetic");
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
		[0, 130],
		[10, 150],
	] as const) {
		const rec = {
			timestamp: new Date(start.getTime() + sec * 1000),
			heartRate: hr,
		};
		encoder.onMesg(RECORD, { mesgNum: RECORD, ...rec });
	}
	const fitBytes = Buffer.from(encoder.close());

	const mockBatch = (withFit: boolean) => {
		fetchMock
			.mockResolvedValueOnce(new Response("test.token.batch"))
			.mockResolvedValueOnce(Response.json({ sleepTimeSeconds: 25200 }))
			.mockResolvedValueOnce(Response.json({ restingHeartRate: 52 }))
			.mockResolvedValueOnce(new Response(null, { status: 204 }))
			.mockResolvedValueOnce(
				Response.json([{ activityId: 777, duration: 1800, averageHR: 145 }]),
			)
			.mockResolvedValueOnce(
				Response.json({
					hrvSummary: { lastNightAvg: 64, lastNight5MinHigh: 82 },
				}),
			)
			.mockResolvedValueOnce(Response.json({ averageSpO2: 97 }))
			.mockResolvedValueOnce(
				Response.json([{ generic: { vo2MaxPreciseValue: 51.4 } }]),
			)
			.mockResolvedValueOnce(Response.json({ heartRateValues: [] }))
			.mockResolvedValueOnce(Response.json({ sleepTimeSeconds: 24000 }))
			.mockResolvedValueOnce(Response.json({ restingHeartRate: 53 }))
			.mockResolvedValueOnce(Response.json([{ charged: 60, drained: 40 }]))
			.mockResolvedValueOnce(Response.json([]))
			.mockResolvedValueOnce(new Response(null, { status: 204 }))
			.mockResolvedValueOnce(new Response(null, { status: 204 }))
			.mockResolvedValueOnce(Response.json([]))
			.mockResolvedValueOnce(Response.json({ heartRateValues: [] }));
		if (withFit) fetchMock.mockResolvedValueOnce(new Response(fitBytes));
	};

	const fetchMock = vi.spyOn(globalThis, "fetch");
	mockBatch(true);
	const first = await syncGarminBatch(db, owner, { days: 2, trigger: "cron" });
	expect(first).toMatchObject({
		status: 200,
		accepted: 14,
		duplicates: 0,
		empty: 3,
		failed: 0,
		fitSynced: 1,
		days: 2,
		endpoints: 8,
	});
	expect(fetchMock).toHaveBeenCalledTimes(18);

	fetchMock.mockClear();
	mockBatch(false);
	const second = await syncGarminBatch(db, owner, { days: 2, trigger: "cron" });
	expect(second).toMatchObject({
		status: 200,
		accepted: 0,
		duplicates: 13,
		empty: 3,
		failed: 0,
		fitSynced: 0,
	});
	expect(fetchMock).toHaveBeenCalledTimes(17);

	fetchMock.mockClear();
	fetchMock
		.mockResolvedValueOnce(new Response("test.token.batch"))
		.mockResolvedValueOnce(
			new Response("slow down", {
				status: 429,
				headers: { "retry-after": "120" },
			}),
		);
	const limited = await syncGarminBatch(db, owner, {
		days: 2,
		trigger: "manual",
	});
	expect(limited.status).toBe(429);
	expect(fetchMock).toHaveBeenCalledTimes(2);
	await expect(
		syncGarminBatch(db, owner, { days: 1, trigger: "manual" }),
	).rejects.toMatchObject({ status: 429 });
});
test("UI sync endpoint and scheduled cron handler enforce auth, origin and config gates", async () => {
	await admin(owner, (q) =>
		q("UPDATE health.sync_jobs SET retry_at=NULL WHERE provider='garmin'"),
	);
	const origin = "https://health-os.example";
	vi.stubEnv("APP_ORIGIN", origin);
	vi.stubEnv("ENABLE_GARMIN", "false");
	expect(await runScheduledGarminSync(db, () => owner)).toEqual({
		skipped: true,
	});
	vi.stubEnv("ENABLE_GARMIN", "true");
	vi.stubEnv("GARMIN_API_KEY", "synthetic");
	vi.stubEnv("ENABLE_NEON_DB", "true");
	vi.stubEnv("ALLOW_REMOTE_HEALTH", "false");
	expect(await runScheduledGarminSync(db, () => owner)).toEqual({
		skipped: true,
	});
	vi.stubEnv("ENABLE_NEON_DB", "false");

	const makeReq = (body: unknown, reqOrigin = origin) =>
		new Request(`${origin}/api/sync/garmin/run`, {
			method: "POST",
			headers: { origin: reqOrigin, "content-type": "application/json" },
			body: JSON.stringify(body),
		});
	expect(
		(await runGarminUiSync(makeReq({}), db, async () => null)).status,
	).toBe(401);
	expect(
		(
			await runGarminUiSync(
				makeReq({}, "https://evil.example"),
				db,
				async () => owner,
			)
		).status,
	).toBe(403);
	expect(
		(await runGarminUiSync(makeReq({ days: 8 }), db, async () => owner)).status,
	).toBe(400);

	const fetchMock = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValueOnce(new Response("test.token.ui"))
		.mockResolvedValue(new Response(null, { status: 204 }));
	const uiRes = await runGarminUiSync(
		makeReq({ days: 1 }),
		db,
		async () => owner,
	);
	expect(uiRes.status).toBe(200);
	expect(await uiRes.json()).toMatchObject({
		accepted: 0,
		duplicates: 0,
		empty: 8,
		failed: 0,
		fitSynced: 0,
		days: 1,
		endpoints: 8,
	});
	expect(fetchMock).toHaveBeenCalledTimes(9);
	fetchMock
		.mockResolvedValueOnce(new Response("test.token.cron"))
		.mockResolvedValue(new Response(null, { status: 204 }));
	const cronRes = await runScheduledGarminSync(db, () => owner);
	expect(cronRes).toMatchObject({ skipped: false, status: 200 });
});
test("encrypted restore into a separate empty database preserves checksums and excludes tokens", async () => {
	const key = randomBytes(32);
	const bytes = await admin(owner, (q) => backup(q, owner, key));
	expect(bytes.includes("demo-id")).toBe(false);
	expect(() => decrypt(bytes, randomBytes(32), owner)).toThrow();
	expect(() => decrypt(bytes, key, other)).toThrow();
	const tampered = Buffer.from(bytes);
	tampered[33] = 255 - (bytes[33] ?? 0);
	expect(() => decrypt(tampered, key, owner)).toThrow();
	const fresh = new PGlite();
	try {
		await fresh.exec(sql);
		const target = adapter(fresh, true);
		await target(owner, (q) => restore(q, owner, key, bytes));
		expect(
			await target(owner, (q) => q("SELECT * FROM health.tokens")),
		).toEqual([]);
		const copy = await target(owner, (q) => backup(q, owner, key));
		expect(decrypt(copy, key, owner)).toEqual(decrypt(bytes, key, owner));
		await expect(
			target(owner, (q) => restore(q, owner, key, bytes)),
		).rejects.toThrow();
	} finally {
		await fresh.close();
	}
}, 30000);
test("remote database test mode blocks changed records and Garmin before any connection", async () => {
	vi.stubEnv("ENABLE_NEON_DB", "true");
	vi.stubEnv("ALLOW_REMOTE_HEALTH", "false");
	const fake = vi.fn(async () => {
		throw Error("connection forbidden");
	});
	const attempt = (value: object, scope: "apple" | "garmin") =>
		ingest(
			new Request("http://localhost", {
				method: "POST",
				body: JSON.stringify(value),
				headers: {
					authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
				},
			}),
			scope,
			fake,
			() => owner,
		);
	expect(
		(
			await attempt(
				{ ...fixture, records: [{ ...fixture.records[0], value: 81 }] },
				"apple",
			)
		).status,
	).toBe(403);
	expect(
		(
			await attempt(
				{ day: "2000-01-01", batchId: "demo", endpoint: "sleep" },
				"garmin",
			)
		).status,
	).toBe(403);
	expect(fake).not.toHaveBeenCalled();
});
test("without owner context the restricted database role sees no rows", async () => {
	await pg.transaction(async (tx) => {
		await tx.query("SET LOCAL ROLE health_app");
		for (const name of [
			"raw_records",
			"tokens",
			"daily_metrics",
			"samples",
			"sync_jobs",
		]) {
			expect((await tx.query(`SELECT * FROM health.${name}`)).rows).toEqual([]);
		}
	});
});
