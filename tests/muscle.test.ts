import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, test } from "vitest";
import type { Query } from "../src/db/connection.ts";
import { trainingChange, trainingLibrary } from "../src/db/training.ts";
import { day, hour, muscleRows, muscleSummary } from "../src/engines/muscle.ts";
import { roundStats } from "../src/engines/training.ts";
import { command } from "../src/validation/training.ts";
import { workout } from "../src/validation/workouts.ts";

const at = Date.parse("2026-02-02T00:00:00Z");
const session = (end: number, rir?: number) =>
	workout.parse({
		kind: "strength",
		id: randomUUID(),
		minutes: 60,
		startedAt: new Date(end - hour).toISOString(),
		sets: [
			{
				exercise: "Supino",
				muscle: "chest",
				secondary: "triceps",
				kg: 40,
				reps: 10,
				warmup: false,
				rir,
			},
			{
				exercise: "Supino",
				muscle: "chest",
				secondary: "triceps",
				kg: 20,
				reps: 10,
				warmup: true,
			},
		],
	});
test("muscle scores include older residuals, use valid RIR and never count duplicates, warmups or future events", () => {
	const a = session(at - day, 0),
		b = session(at),
		c = session(at - 8 * day, 4);
	const sessions = [a, b, c, a, session(at + 1)];
	const rows = muscleRows(sessions, at);
	const primary = rows.find((r) => r.key === "chest"),
		secondary = rows.find((r) => r.key === "triceps");
	const residual = 1 + 1.5 / 2 + 0.7 / 256;
	expect(primary?.state.residual).toBeCloseTo(residual);
	expect(primary?.state.linearResidual).toBeCloseTo(1.75);
	expect(primary?.score).toBeCloseTo(100 * Math.exp(-residual / 10));
	expect(primary?.week).toMatchObject({
		direct: 2,
		indirect: 0,
		count: 2,
		rir: 1,
		volume: 800,
		ratio: 2,
	});
	expect(secondary?.week).toMatchObject({
		indirect: 1,
		volume: 400,
		weighted: 1.25,
	});
	expect(secondary?.state.residual).toBeCloseTo(residual / 2);
	expect(muscleSummary([b], at + day)[0]?.readiness).toBeGreaterThan(
		muscleSummary([b], at)[0]?.readiness ?? 100,
	);
	expect(muscleSummary([b], at - 1)).toEqual([]);
	expect(muscleSummary([b], at + 43 * day)).toEqual([]);
	expect(
		muscleRows([b], at + day, {
			model: "linear",
			groups: { chest: { q: 1, halfLife: 48, name: "Peito" } },
		}).find((r) => r.key === "chest")?.score,
	).toBeCloseTo(100 * Math.exp(-0.5));
});
test("round intervals need measured samples and adequate rest before HRR60 is shown", () => {
	const w = workout.parse({
		kind: "jiu",
		id: randomUUID(),
		gear: "nogi",
		practice: "drills",
		sensor: "CIRQA · bíceps",
		minutes: 3,
		startedAt: new Date(at).toISOString(),
		roundOffset: 10,
		rounds: [
			{ seconds: 30, rest: 60 },
			{ seconds: 30, rest: 45 },
		],
	});
	if (w.kind !== "jiu") throw Error();
	const samples = [10, 25, 40, 100, 115, 130, 175].map((second) => ({
		second,
		bpm: second <= 40 ? 170 : 135,
	}));
	const result = roundStats(w, { durationSeconds: 180, samples });
	expect(result[0]).toMatchObject({
		start: 10,
		end: 40,
		peak: 170,
		average: 170,
		hrr: 35,
	});
	expect(result[1]?.hrr).toBeNull();
	expect(
		roundStats(w, { durationSeconds: 180, samples: [] })[0]?.average,
	).toBeNull();
	expect(muscleSummary([w], at + day)).toEqual([]);
});
test("versioned plans, drafts and model choices survive reload and stay owner scoped", async () => {
	const pg = new PGlite();
	try {
		for (const name of [
			"001_foundation",
			"004_workouts",
			"005_training_history",
			"012_training",
		])
			await pg.exec(await readFile(`migrations/${name}.sql`, "utf8"));
		const owner = randomUUID(),
			key = randomUUID();
		await pg.transaction(async (tx) => {
			await tx.query("SET LOCAL ROLE health_app");
			const q: Query = async <T>(sql: string, args?: unknown[]) =>
				(await tx.query<T>(sql, args)).rows;
			await q("SELECT set_config('health.owner',$1,true)", [owner]);
			const plan = { day: "2026-02-02", kind: "jiu", title: "Gi" };
			for (const action of [
				{ category: "plan", key, value: { ...plan, done: false } },
				{ category: "plan", key, value: { ...plan, done: true } },
				{
					category: "draft",
					key: "current",
					value: {
						data: {
							kind: "strength",
							rows: 1,
							fields: [["exercise-0", "Supino"]],
						},
					},
				},
				{
					category: "settings",
					key: "muscles-v1",
					value: {
						model: "linear",
						groups: { chest: { q: 12, halfLife: 32, name: "Peito" } },
					},
				},
			]) {
				const parsed = command.parse(action);
				await trainingChange(q, owner, parsed, new Date(at));
				await trainingChange(q, owner, parsed, new Date(at));
			}
			const list = await trainingLibrary(q, true);
			expect(list.planning).toBe(true);
			expect(list.plans).toEqual([{ ...plan, done: true, key }]);
			expect(list.settings?.groups.chest?.q).toBe(12);
			expect(list.draft?.fields).toEqual([["exercise-0", "Supino"]]);
			expect((await q("SELECT * FROM health.training_history")).length).toBe(4);
			await q("SELECT set_config('health.owner',$1,true)", [randomUUID()]);
			expect((await trainingLibrary(q, true)).plans).toEqual([]);
		});
	} finally {
		await pg.close();
	}
}, 30000);
