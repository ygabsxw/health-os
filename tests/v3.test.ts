import { randomBytes, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, vi } from "vitest";
import { backup, decrypt, restore } from "../scripts/backup.ts";
import type { Database, Query } from "../src/db/connection.ts";
import { reportDays } from "../src/db/insights.ts";
import { saveJournal } from "../src/db/journal.ts";
import { compute, history } from "../src/db/lab.ts";
import { saveBodyMeasurement, saveUserSettings } from "../src/db/settings.ts";
import { saveSleep } from "../src/db/sleep.ts";
import { defaults } from "../src/engines/contracts.ts";
import { halfHeartRate, load, loadTrend, strain } from "../src/engines/load.ts";
import { planNight } from "../src/engines/planner.ts";
import { dashboard } from "../src/server/dashboard.ts";
import { exportHandler } from "../src/server/settings.ts";
import { userSettingsBody } from "../src/validation/settings.ts";

test("average HR produces a labeled estimate without generating beats or zone minutes", () => {
	const result = load(
		{
			day: "2026-04-12",
			sessions: [
				{ durationSeconds: 1200, averageBpm: 155, samples: [] },
				{
					durationSeconds: 60,
					samples: [
						{ second: 0, bpm: 100 },
						{ second: 30, bpm: 110 },
						{ second: 60, bpm: 100 },
					],
				},
			],
		},
		{
			...defaults,
			maxHr: 200,
			references: { ...defaults.references, edwards: 100 },
		},
	);
	expect(result.edwards.value).toBeCloseTo(61);
	expect(result.edwards.strain).toBeCloseTo(strain(61, 100));
	expect(result.edwards.coverage).toBeCloseTo(1 / 21);
	expect(result.sessions[0]?.zones).toBeNull();
	expect(result.edwards.confidence).toBe("provisória");
});

test("V3 sleep overlay, local dates, ownership, planner, revision replay and encrypted restore", async () => {
	const owner = randomUUID(),
		pg = new PGlite(),
		other = new PGlite(),
		zone = "America/Sao_Paulo";
	const connect =
		(p: PGlite, admin = false): Database =>
		(id, work) =>
			p.transaction(async (tx) => {
				if (!admin) await tx.query("SET LOCAL ROLE health_app");
				await tx.query("SELECT set_config('health.owner',$1,true)", [id]);
				const query: Query = async <T>(sql: string, args?: unknown[]) =>
					(await tx.query<T>(sql, args)).rows;
				return work(query);
			});
	const db = connect(pg);
	const day = "2025-04-22",
		now = new Date("2027-05-12T16:00:00Z");
	try {
		vi.stubEnv("APP_TIMEZONE", zone);
		const schema = await Promise.all(
			(await readdir("migrations"))
				.filter((f) => f.endsWith(".sql"))
				.sort()
				.map((f) => readFile(`migrations/${f}`, "utf8")),
		);
		for (const p of [pg, other]) await p.exec(schema.join("\n"));
		const night = {
			start: "2025-04-22T01:00:00.000Z",
			wake: "2025-04-22T09:00:00.000Z",
			nap: false,
			awake: 20,
		};
		const body = {
			day,
			revision: 0,
			sessions: [night],
			quality: 7,
			noNaps: true,
			freeDay: false,
		};
		const save = () => db(owner, (q) => saveSleep(q, owner, body, zone, now));
		expect(await save()).toBe(1);
		expect(await save()).toBe(1);
		await expect(
			db(owner, (q) =>
				saveSleep(q, owner, { ...body, day: "2025-04-21" }, zone, now),
			),
		).rejects.toThrow();
		await expect(
			db(owner, (q) => saveSleep(q, owner, { ...body, quality: 4 }, zone, now)),
		).rejects.toThrow();
		await db(owner, (q) =>
			saveUserSettings(
				q,
				owner,
				0,
				userSettingsBody.parse({ goals: { sleepMinutes: 500 } }),
			),
		);
		const get = async (id: string) => {
			const res = await dashboard(
				new Request(`https://localhost/api/dashboard?end=${day}`),
				db,
				async () => id,
				now,
			);
			expect(res.status).toBe(200);
			return res.json();
		};
		const { days } = await get(owner);
		expect(days.at(-1).sleep).toMatchObject({
			minutes: 460,
			inBed: 480,
			target: 500,
			score: { value: 92 },
		});
		expect((await get(randomUUID())).days.at(-1).sleep.minutes).toBeNull();
		expect(planNight(days, 500, "07:00", body)).toMatchObject({
			target: 500,
			bedtime: "22:40",
			nap: 0,
			debt: null,
		});
		await db(owner, (q) =>
			saveJournal(
				q,
				owner,
				{
					id: randomUUID(),
					day,
					time: "07:00",
					revision: 0,
					body: { kind: "checkin", period: "morning", energy: 8, fatigue: 2 },
				},
				zone,
				now,
			),
		);
		await db(owner, (q) =>
			saveBodyMeasurement(q, owner, {
				id: randomUUID(),
				measuredAt: day,
				weightKg: 72,
				waistCm: null,
				bodyFatPct: null,
				extra: [{ name: "Braço", cm: 32 }],
				note: "",
			}),
		);
		for (const [date, kg] of [
			["2025-04-15", 35],
			[day, 40],
		] as const) {
			const id = randomUUID(),
				startedAt = `${date}T12:00:00Z`;
			const body = {
				kind: "strength",
				id,
				startedAt,
				minutes: 50,
				sets: [
					{ exercise: "Supino", kg: 50, reps: 1, warmup: true },
					{ exercise: "Supino", kg, reps: 6, warmup: false, muscle: "chest" },
				],
			};
			await db(owner, (q) =>
				q(
					"INSERT INTO health.workouts(owner_id,id,started_at,details) VALUES ($1,$2,$3,$4)",
					[owner, id, startedAt, JSON.stringify(body)],
				),
			);
		}
		const report = await db(owner, (q) =>
			reportDays(q, owner, day, day, now, zone),
		);
		expect(report.records[0]).toMatchObject({
			energy: 8,
			fatigue: 2,
			logged: true,
			volumeKg: 240,
			strengthBests: [{ exercise: "Supino", kg: 40, previous: 35 }],
			weightKg: 72,
		});
		const res = await exportHandler(
			new Request("https://localhost/api/export?format=json"),
			db,
			async () => owner,
			now,
		);
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			journal: [{ day }],
			bodyMeasurements: [{ extra: [{ name: "Braço", cm: 32 }] }],
		});
		const rerun = () =>
			db(owner, (q) =>
				compute(
					q,
					owner,
					day,
					day,
					now.toISOString(),
					zone,
					defaults,
					false,
					true,
				),
			);
		expect((await rerun()).inserted).toBe(1);
		expect((await rerun()).inserted).toBe(0);
		expect(
			await db(owner, (q) => history(q, day, day, undefined)),
		).toMatchObject([{ retroactive: true, version: "3.0.0" }]);
		const key = randomBytes(32),
			bytes = await db(owner, (q) => backup(q, owner, key));
		expect(decrypt(bytes, key, owner).version).toBe(12);
		await connect(other, true)(owner, (q) => restore(q, owner, key, bytes));
		const copy = await connect(other)(owner, (q) => backup(q, owner, key));
		expect(decrypt(copy, key, owner)).toEqual(decrypt(bytes, key, owner));
	} finally {
		await pg.close();
		await other.close();
		vi.unstubAllEnvs();
	}
}, 30000);

test("load trends break on missing days and HR comparisons require both halves", () => {
	const history = Array(42).fill(100);
	expect(loadTrend(history)).toMatchObject({
		ctl: 100,
		atl: 100,
		tsb: 0,
		acwr: 1,
	});
	expect(loadTrend([...history, null, 0])).toMatchObject({
		coverage: 1,
		ctl: null,
		atl: null,
		tsb: null,
		acwr: null,
	});
	const samples = Array.from({ length: 41 }, (_, i) => ({
		second: i * 30,
		bpm: 100 + i,
	}));
	expect(halfHeartRate({ durationSeconds: 1200, samples })).toMatchObject({
		first: 110,
		second: 130,
	});
	expect(
		halfHeartRate({ durationSeconds: 1200, samples: samples.slice(0, 28) }),
	).toBeNull();
});
