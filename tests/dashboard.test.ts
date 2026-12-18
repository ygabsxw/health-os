import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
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
import { example } from "../src/app/dashboard/example.ts";
import { journal, record } from "../src/db/checkins.ts";
import type { Database, Query } from "../src/db/connection.ts";
import { compute } from "../src/db/lab.ts";
import { defaults, localDay, shift } from "../src/engines/contracts.ts";
import { dashboard } from "../src/server/dashboard.ts";

const pg = new PGlite(),
	owner = randomUUID(),
	other = randomUUID(),
	origin = "http://localhost:3000";
const schema = (
	await Promise.all(
		["001_foundation", "002_lab", "003_checkins"].map((s) =>
			readFile(`migrations/${s}.sql`, "utf8"),
		),
	)
).join("\n");
const zone = "America/Sao_Paulo";
function connect(base: PGlite, admin = false): Database {
	return (id, work) =>
		base.transaction(async (tx) => {
			if (!admin) await tx.query("SET LOCAL ROLE health_app");
			await tx.query("SELECT set_config('health.owner',$1,true)", [id]);
			const q: Query = async <T>(s: string, p?: unknown[]) =>
				(await tx.query<T>(s, p)).rows;
			return work(q);
		});
}
const db = connect(pg);
const day = localDay(new Date(), zone);
const body = {
	day,
	revision: 0,
	energy: 0,
	fatigue: 4,
	stress: 1,
	soreness: 10,
};
function request(
	value?: unknown,
	host = origin,
	who: string | null = owner,
	query = "",
) {
	return dashboard(
		new Request(
			origin + query,
			value === undefined
				? {}
				: {
						method: "POST",
						headers: { origin: host, "content-type": "application/json" },
						body: JSON.stringify(value),
					},
		),
		db,
		async () => who,
	);
}
beforeAll(async () => {
	await pg.exec(schema);
}, 30000);
afterAll(async () => {
	await pg.close();
});
beforeEach(() => {
	vi.stubEnv("APP_ORIGIN", origin);
	vi.stubEnv("APP_TIMEZONE", zone);
	vi.stubEnv("ENABLE_NEON_DB", "false");
	vi.stubEnv("ALLOW_REMOTE_HEALTH", "false");
});
afterEach(() => {
	vi.unstubAllEnvs();
});
test("session, origin, validation, replay window and remote consent are enforced", async () => {
	expect((await request(undefined, origin, null)).status).toBe(401);
	expect((await request(body, origin, null)).status).toBe(401);
	expect((await request(body, "https://example.invalid")).status).toBe(403);
	for (const input of [
		{ ...body, owner },
		{ ...body, energy: 11 },
		{ ...body, fatigue: -1 },
		{ ...body, soreness: 1.5 },
	]) {
		expect((await request(input)).status).toBe(400);
	}
	expect((await request({ ...body, day: shift(day, -1) })).status).toBe(409);
	expect(
		(await request(undefined, origin, owner, `?end=${shift(day, 1)}`)).status,
	).toBe(400);
	vi.stubEnv("ENABLE_NEON_DB", "true");
	expect((await request(body)).status).toBe(403);
	expect((await (await request()).json()).persistence).toBe("blocked");
});
test("check-in records zeros, changes only by revision, never applies future scores and is owner scoped", async () => {
	const first = await request(body);
	expect(first.status).toBe(200);
	expect(await first.json()).toEqual({ revision: 1 });
	expect(await (await request(body)).json()).toEqual({ revision: 1 });
	expect((await request({ ...body, energy: 7 })).status).toBe(409);
	expect(
		await (await request({ ...body, revision: 1, energy: 7 })).json(),
	).toEqual({ revision: 2 });
	const res = await request();
	expect(res.headers.get("cache-control")).toContain("no-store");
	const overview = await res.json();
	expect(overview.days).toHaveLength(30);
	expect(overview.days.at(-1).checkin).toEqual({
		...body,
		revision: 2,
		energy: 7,
	});
	expect(overview.days.at(-1).recovery.value).toBeNull();
	expect(overview.days.at(-2).checkin).toBeNull();
	expect(
		(await (await request(undefined, origin, other)).json()).days.at(-1)
			.checkin,
	).toBeNull();
	await db(owner, async (q) => {
		const at = new Date().toISOString();
		const calc = await compute(q, owner, day, day, at, zone, defaults, true);
		expect(calc.results[0]?.recovery.signals.check).toBe(0.75);
		expect(await journal(q, day, day, "2000-01-01T00:00:00Z", zone)).toEqual(
			[],
		);
	});
	await expect(db(other, (q) => record(q, owner, body))).rejects.toThrow();
	await expect(
		db(owner, (q) => q("DELETE FROM health.checkins")),
	).rejects.toThrow();
});
test("manifest v3 restores the journal including previous revisions", async () => {
	const key = randomBytes(32);
	const id = randomUUID();
	await db(id, (q) => record(q, id, body));
	await db(id, (q) => record(q, id, { ...body, revision: 1, energy: 3 }));
	const bytes = await db(id, (q) => backup(q, id, key));
	expect(decrypt(bytes, key, id).version).toBe(3);
	const dest = new PGlite();
	try {
		await dest.exec(schema);
		await connect(dest, true)(id, (q) => restore(q, id, key, bytes));
		expect(
			await connect(dest)(id, (q) =>
				q("SELECT energy FROM health.checkins ORDER BY revision"),
			),
		).toEqual([{ energy: 0 }, { energy: 3 }]);
	} finally {
		await dest.close();
	}
}, 30000);
test("isolated demo uses the engines and supports an updated subjective report", () => {
	const a = example(day, day, null),
		b = example(day, day, body);
	expect(a.persistence).toBe("demo");
	expect(a.days.at(-1)?.checkin).toBeNull();
	expect(a.days.at(-1)?.recovery.coverage).toBe(0.85);
	expect(b.days.at(-1)?.recovery.coverage).toBe(1);
	expect(b.days.at(-1)?.checkin).toEqual(body);
	expect(b.days.at(-1)?.recovery.value).not.toBe(a.days.at(-1)?.recovery.value);
	expect(a.days.at(-1)?.sleep.minutes).toBeGreaterThan(0);
	expect(a.days.at(-1)?.strain).toBeGreaterThan(0);
});

test("daily battery exposes only confirmed deltas from a single report", async () => {
	const id = randomUUID(),
		job = randomUUID();
	await db(id, async (q) => {
		await q(
			"INSERT INTO health.sync_jobs(owner_id,id,provider,batch_id,digest,state,accepted,duplicates) VALUES ($1,$2,'garmin','synthetic',$3,'done',1,0)",
			[id, job, "1".repeat(64)],
		);
		await q(
			"INSERT INTO health.raw_records(owner_id,id,job_id,source,kind,external_id,revision,digest,payload) VALUES($1,$2,$3,'garmin','battery',$4,1,$5,$6)",
			[
				id,
				randomUUID(),
				job,
				day,
				"2".repeat(64),
				JSON.stringify([
					{ charged: 0, drained: 32, privateField: "synthetic-only" },
				]),
			],
		);
	});
	const data = await (await request(undefined, origin, id)).json();
	expect(data.battery).toEqual({ charged: 0, drained: 32 });
	expect(JSON.stringify(data)).not.toContain("synthetic-only");
});
test("dashboard shows retroactively synced past sleep and exposes Garmin sync flags", async () => {
	const id = randomUUID(),
		job = randomUUID(),
		rawId = randomUUID(),
		yesterday = shift(day, -1);
	await db(id, async (q) => {
		await q(
			"INSERT INTO health.sync_jobs(owner_id,id,provider,batch_id,digest,state,accepted,duplicates) VALUES ($1,$2,'garmin','retro',$3,'done',1,0)",
			[id, job, "3".repeat(64)],
		);
		await q(
			"INSERT INTO health.raw_records(owner_id,id,job_id,source,kind,external_id,revision,digest,payload,created_at) VALUES($1,$2,$3,'garmin','sleep',$4,1,$5,$6,now())",
			[id, rawId, job, yesterday, "4".repeat(64), "{}"],
		);
		await q(
			"INSERT INTO health.daily_metrics(owner_id,raw_id,local_day,metric,value,unit,created_at) VALUES($1,$2,$3,'sleepTimeSeconds',27000,'s',now())",
			[id, rawId, yesterday],
		);
	});
	vi.stubEnv("ENABLE_GARMIN", "false");
	const disabledOverview = await (await request(undefined, origin, id)).json();
	expect(disabledOverview.garminEnabled).toBe(false);
	expect(disabledOverview.autoSync).toBe(false);
	const yesterdayRow = disabledOverview.days.find(
		(d: { day: string }) => d.day === yesterday,
	);
	expect(yesterdayRow.sleep.minutes).toBe(450);
	expect(yesterdayRow.sleep.score.value).toBeCloseTo((450 / 465) * 100, 4);

	vi.stubEnv("ENABLE_GARMIN", "true");
	vi.stubEnv("GARMIN_API_KEY", "synthetic");
	const enabledOverview = await (await request(undefined, origin, id)).json();
	expect(enabledOverview.garminEnabled).toBe(true);
	expect(enabledOverview.autoSync).toBe(true);
});
test("dashboard surfaces Garmin daily readings and activities without leaking raw payloads", async () => {
	const id = randomUUID(),
		job = randomUUID();
	await db(id, async (q) => {
		await q(
			"INSERT INTO health.sync_jobs(owner_id,id,provider,batch_id,digest,state,accepted,duplicates) VALUES ($1,$2,'garmin','readings',$3,'done',5,0)",
			[id, job, "5".repeat(64)],
		);
		const records: [string, string, unknown][] = [
			[
				"sleep",
				day,
				{
					sleepTimeSeconds: 25200,
					averageRespirationValue: 14.5,
					averageSpO2Value: 97,
					privateSecret: "garmin-leak",
				},
			],
			[
				"summary",
				day,
				{
					restingHeartRate: 53,
					averageStressLevel: 24,
					avgWakingRespirationValue: 16,
					totalSteps: 8400,
					activeKilocalories: 510,
					privateSecret: "garmin-leak",
				},
			],
			["battery", day, [{ charged: 55, drained: 28 }]],
			[
				"hrv",
				day,
				{
					hrvSummary: { lastNightAvg: 66, lastNight5MinHigh: 88 },
					privateSecret: "garmin-leak",
				},
			],
			["vo2", day, [{ generic: { vo2MaxPreciseValue: 52.1 } }]],
			[
				"activities",
				day,
				[
					{
						activityId: 99,
						activityName: "Corrida Noturna",
						duration: 2400,
						distance: 6200,
						averageHR: 152,
						calories: 480,
						privateSecret: "garmin-leak",
					},
				],
			],
			[
				"activity_hr",
				"99",
				{
					day,
					activityId: 99,
					durationSeconds: 2400,
					maxHrObserved: 175,
					samples: Array.from({ length: 161 }, (_, i) => ({
						second: i * 15,
						bpm: 150,
					})),
				},
			],
		];
		for (const [idx, [kind, extId, payload]] of records.entries()) {
			await q(
				"INSERT INTO health.raw_records(owner_id,id,job_id,source,kind,external_id,revision,digest,payload) VALUES($1,$2,$3,'garmin',$4,$5,1,$6,$7)",
				[
					id,
					randomUUID(),
					job,
					kind,
					extId,
					String.fromCharCode(97 + idx).repeat(64),
					JSON.stringify(payload),
				],
			);
		}
	});
	const res = await request(undefined, origin, id);
	expect(res.status).toBe(200);
	const overview = await res.json();
	expect(JSON.stringify(overview)).not.toContain("garmin-leak");
	const todayRow = overview.days.at(-1);
	expect(todayRow.recovery.value).toBeNull();
	expect(todayRow.strain).toBeGreaterThan(0);
	expect(todayRow.strain).toBeLessThanOrEqual(21);
	expect(todayRow.garmin).toEqual({
		restingHeartRate: 53,
		hrvAvg: 66,
		hrvHigh: 88,
		stressAvg: 24,
		spo2Avg: 97,
		respirationAvg: 14.5,
		vo2Max: 52.1,
		steps: 8400,
		activeCalories: 510,
		batteryCharged: 55,
		batteryDrained: 28,
		fitActivities: 1,
		activities: [
			{
				id: "99",
				name: "Corrida Noturna",
				durationSec: 2400,
				distanceM: 6200,
				avgHr: 152,
				calories: 480,
			},
		],
	});
});
test("dashboard computes provisional recovery from Garmin HRV/RHR and strain from FIT and rest day", async () => {
	const fullPg = new PGlite();
	const diarySql = await readFile("migrations/008_diary.sql", "utf8");
	try {
		await fullPg.exec(`${schema}\n${diarySql}`);
		const fullDb = connect(fullPg);
		const id = randomUUID(),
			job = randomUUID();
		await fullDb(id, async (q) => {
			await q(
				"INSERT INTO health.sync_jobs(owner_id,id,provider,batch_id,digest,state,accepted,duplicates) VALUES ($1,$2,'garmin','full',$3,'done',10,0)",
				[id, job, "7".repeat(64)],
			);
			let seq = 0;
			const insertRaw = (kind: string, extId: string, payload: unknown) => {
				seq++;
				const digest = seq.toString(16).padStart(64, "0");
				return q(
					"INSERT INTO health.raw_records(owner_id,id,job_id,source,kind,external_id,revision,digest,payload) VALUES($1,$2,$3,'garmin',$4,$5,1,$6,$7)",
					[id, randomUUID(), job, kind, extId, digest, JSON.stringify(payload)],
				);
			};
			for (const offset of [-3, -2, -1, 0]) {
				const d = shift(day, offset);
				await insertRaw("hrv", d, {
					hrvSummary: {
						lastNightAvg: 58 + offset * 2,
						lastNight5MinHigh: 78,
					},
				});
				await insertRaw("summary", d, { restingHeartRate: 54 - offset });
				const sleepRawId = randomUUID();
				await q(
					"INSERT INTO health.raw_records(owner_id,id,job_id,source,kind,external_id,revision,digest,payload) VALUES($1,$2,$3,'garmin','sleep',$4,1,$5,$6)",
					[
						id,
						sleepRawId,
						job,
						d,
						(++seq).toString(16).padStart(64, "0"),
						JSON.stringify({ sleepTimeSeconds: 26000 }),
					],
				);
				await q(
					"INSERT INTO health.daily_metrics(owner_id,raw_id,local_day,metric,value,unit) VALUES($1,$2,$3,'sleepTimeSeconds',26000,'s')",
					[id, sleepRawId, d],
				);
			}
			await insertRaw("activity_hr", "501", {
				day,
				activityId: 501,
				durationSeconds: 1800,
				maxHrObserved: 170,
				samples: Array.from({ length: 121 }, (_, idx) => ({
					second: idx * 15,
					bpm: 145,
				})),
			});
			await q(
				"INSERT INTO health.diary_entries(owner_id,day,revision,body) VALUES($1,$2,1,$3)",
				[id, shift(day, -1), JSON.stringify({ rest: true })],
			);
		});
		const res = await dashboard(new Request(origin), fullDb, async () => id);
		expect(res.status).toBe(200);
		const overview = await res.json();
		const todayRow = overview.days.at(-1);
		const yesterdayRow = overview.days.at(-2);
		expect(todayRow.recovery.value).toBeTypeOf("number");
		expect(todayRow.recovery.confidence).toBe("provisória");
		expect(todayRow.strain).toBeGreaterThan(0);
		expect(yesterdayRow.strain).toBe(0);
	} finally {
		await fullPg.close();
	}
});
