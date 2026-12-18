import { randomBytes, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, vi } from "vitest";
import { backup, decrypt, restore } from "../scripts/backup.ts";
import type { Database, Query } from "../src/db/connection.ts";
import { shift } from "../src/engines/contracts.ts";
import { association, average } from "../src/engines/insights.ts";
import { insights } from "../src/server/insights.ts";
import type { ReportDay } from "../src/validation/insights.ts";

const day = "2026-01-20";
const origin = "http://localhost:3000";
const now = new Date(`${day}T20:00:00Z`);
function synthetic(offset: number): ReportDay {
	return {
		day: shift(day, offset - 12),
		sleepMinutes: offset * 10,
		energy: offset * 2,
		fatigue: 0,
		recovery: null,
		workouts: null,
		srpe: offset,
		calories: null,
		mealCount: 0,
		incompleteCalories: false,
		waterMl: null,
		creatineG: null,
		entry: null,
	};
}
test("reports count only observed values and show sensitivity for matched dates", () => {
	const days = Array.from({ length: 13 }, (_, index) => synthetic(index));
	days[1] = { ...synthetic(1), energy: null, waterMl: 300 };
	expect(average(days, "waterMl")).toEqual({ value: 300, n: 1, days: 13 });
	expect(average(days, "fatigue")).toEqual({ value: 0, n: 13, days: 13 });
	expect(association(days, "sleepMinutes", "energy", 0)).toEqual({
		value: 1,
		n: 12,
		range: { min: 1, max: 1 },
	});
	expect(association(days, "srpe", "sleepMinutes", 1)).toEqual({
		value: 1,
		n: 12,
		range: { min: 1, max: 1 },
	});
	expect(association(days, "sleepMinutes", "fatigue", 0)).toMatchObject({
		value: null,
		range: null,
	});
	expect(association(days.slice(0, 7), "srpe", "energy", 1)).toMatchObject({
		value: null,
		n: 5,
	});
});

const migrationNames = (await readdir("migrations"))
	.filter((name) => name.endsWith(".sql") && name <= "008_diary.sql")
	.sort();
const schema = (
	await Promise.all(
		migrationNames.map((name) => readFile(`migrations/${name}`, "utf8")),
	)
).join("\n");
function connect(pg: PGlite, admin = false): Database {
	return (id, work) =>
		pg.transaction(async (tx) => {
			if (!admin) await tx.query("SET LOCAL ROLE health_app");
			await tx.query("SELECT set_config('health.owner',$1,true)", [id]);
			const q: Query = async <T>(sql: string, args?: unknown[]) =>
				(await tx.query<T>(sql, args)).rows;
			return work(q);
		});
}
test("diary detects concurrent edits, builds owner-scoped reports and survives backup v7", async () => {
	const pg = new PGlite(),
		dest = new PGlite(),
		owner = randomUUID(),
		other = randomUUID();
	const db = connect(pg);
	const draft = {
		day,
		previous: 0,
		text: "Nota sintética",
		caffeineMg: 0,
		rest: true,
	};
	function call(
		body?: object,
		id: string | null = owner,
		{ host = origin, period = "7" } = {},
	) {
		return insights(
			new Request(
				body ? origin : `${origin}?days=${period}`,
				body
					? {
							method: "POST",
							headers: { origin: host, "content-type": "application/json" },
							body: JSON.stringify(body),
						}
					: {},
			),
			db,
			async () => id,
			now,
		);
	}
	try {
		await pg.exec(schema);
		vi.stubEnv("APP_ORIGIN", origin);
		vi.stubEnv("ENABLE_NEON_DB", "false");
		vi.stubEnv("APP_TIMEZONE", "America/Sao_Paulo");
		expect((await call(undefined, null)).status).toBe(401);
		expect(
			(await call(draft, owner, { host: "https://example.invalid" })).status,
		).toBe(403);
		expect((await call({ ...draft, day: shift(day, 1) })).status).toBe(400);
		expect((await call(draft)).status).toBe(200);
		expect((await (await call(draft)).json()).entry.revision).toBe(1);
		expect((await call({ ...draft, text: "Conflito" })).status).toBe(409);
		expect(
			(await call({ ...draft, previous: 1, text: "Revisão" })).status,
		).toBe(200);
		const loggedDay = shift(day, -3);
		await db(owner, async (q) => {
			const id = randomUUID();
			const work = {
				id,
				kind: "strength",
				startedAt: `${loggedDay}T17:00:00Z`,
				minutes: 45,
				rpe: 4,
				sets: [{ exercise: "Sintético", reps: 5, kg: 10, warmup: false }],
			};
			await q(
				"INSERT INTO health.workouts(owner_id,id,started_at,details) VALUES($1,$2,$3,$4)",
				[owner, id, work.startedAt, JSON.stringify(work)],
			);
			const meal = {
				name: "Sintético",
				day: loggedDay,
				items: [
					{
						grams: 100,
						snapshot: {
							name: "Sintético",
							source: "fixture",
							per100: { kcal: 100, protein: null, carbs: null, fat: null },
						},
					},
				],
			};
			await q(
				"INSERT INTO health.nutrition_history(owner_id,kind,id,revision,day,body) VALUES($1,'meal',$2,1,$3,$4)",
				[owner, randomUUID(), loggedDay, JSON.stringify(meal)],
			);
		});
		const report = await (await call()).json();
		expect(report.entries).toHaveLength(14);
		expect(
			report.entries.find((item: ReportDay) => item.day === loggedDay),
		).toMatchObject({
			workouts: 1,
			srpe: 180,
			calories: 100,
			mealCount: 1,
			incompleteCalories: false,
		});
		expect(report.entries.at(-1)).toMatchObject({
			day,
			workouts: 0,
			srpe: 0,
			entry: { text: "Revisão", revision: 2, caffeineMg: 0 },
		});
		expect(report.entries.at(-2)).toMatchObject({
			entry: null,
			workouts: null,
			srpe: null,
			calories: null,
		});
		expect(
			(await (await call(undefined, other)).json()).entries.at(-1).entry,
		).toBeNull();
		expect(
			(await (await call(undefined, owner, { period: "30" })).json()).entries,
		).toHaveLength(60);
		vi.stubEnv("ENABLE_NEON_DB", "true");
		vi.stubEnv("ALLOW_REMOTE_HEALTH", "false");
		expect((await call({ ...draft, previous: 2 })).status).toBe(403);
		const key = randomBytes(32),
			original = await db(owner, (q) => backup(q, owner, key));
		expect(decrypt(original, key, owner).version).toBe(7);
		await dest.exec(schema);
		await connect(dest, true)(owner, (q) => restore(q, owner, key, original));
		const restored = await connect(dest)(owner, (q) => backup(q, owner, key));
		expect(decrypt(restored, key, owner)).toEqual(
			decrypt(original, key, owner),
		);
	} finally {
		vi.unstubAllEnvs();
		await pg.close();
		await dest.close();
	}
}, 30000);
