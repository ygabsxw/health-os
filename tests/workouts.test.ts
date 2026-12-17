import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, vi } from "vitest";
import type { Database, Query } from "../src/db/connection.ts";
import { workouts } from "../src/server/workouts.ts";
import { totals, workout } from "../src/validation/workouts.ts";

const origin = "http://localhost:3000";
const base = {
	id: randomUUID(),
	startedAt: "2026-01-01T10:00:00Z",
	minutes: 60,
};
test("work separates volume and effort, excludes warmups and rejects impossible rounds", () => {
	const input = workout.parse({
		...base,
		kind: "strength",
		rpe: 0,
		sets: [
			{ exercise: "Agachamento", reps: 5, kg: 40, warmup: true },
			{ exercise: "Agachamento", reps: 6, kg: 80, warmup: false },
		],
	});
	expect(totals(input)).toEqual({ volume: 480, srpe: 0 });
	expect(
		workout.safeParse({
			...base,
			kind: "jiu",
			gear: "gi",
			practice: "sparring",
			minutes: 5,
			rounds: [{ seconds: 300, rest: 1 }],
		}).success,
	).toBe(false);
});
test("workouts are owner-scoped, idempotent and blocked by the remote privacy flag", async () => {
	const pg = new PGlite(),
		owner = randomUUID(),
		other = randomUUID();
	const db: Database = (id, work) =>
		pg.transaction(async (tx) => {
			await tx.query("SET LOCAL ROLE health_app");
			await tx.query("SELECT set_config('health.owner',$1,true)", [id]);
			const q: Query = async <T>(sql: string, args?: unknown[]) =>
				(await tx.query<T>(sql, args)).rows;
			return work(q);
		});
	try {
		await pg.exec(await readFile("migrations/001_foundation.sql", "utf8"));
		await pg.exec(await readFile("migrations/004_workouts.sql", "utf8"));
		vi.stubEnv("APP_ORIGIN", origin);
		vi.stubEnv("ENABLE_NEON_DB", "false");
		const input = {
			...base,
			kind: "jiu",
			gear: "gi",
			practice: "sparring",
			rounds: [{ seconds: 300 }],
		};
		const get = (id: string | null) =>
			workouts(new Request(origin), db, async () => id);
		const post = (value: object) =>
			workouts(
				new Request(origin, {
					method: "POST",
					headers: { origin, "content-type": "application/json" },
					body: JSON.stringify(value),
				}),
				db,
				async () => owner,
				new Date("2026-02-01"),
			);
		expect((await get(null)).status).toBe(401);
		expect((await post(input)).status).toBe(200);
		expect((await post(input)).status).toBe(200);
		expect((await post({ ...input, minutes: 45 })).status).toBe(409);
		expect((await (await get(owner)).json()).items).toHaveLength(1);
		expect((await (await get(other)).json()).items).toHaveLength(0);
		vi.stubEnv("ENABLE_NEON_DB", "true");
		vi.stubEnv("ALLOW_REMOTE_HEALTH", "false");
		expect((await post({ ...input, id: randomUUID() })).status).toBe(403);
	} finally {
		vi.unstubAllEnvs();
		await pg.close();
	}
}, 30000);
