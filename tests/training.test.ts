import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, vi } from "vitest";
import { backup, decrypt, restore } from "../scripts/backup.ts";
import { appleWorkouts } from "../src/app/treinos/apple.ts";
import type { Database, Query } from "../src/db/connection.ts";
import { relativeVolumes, trainingSummary } from "../src/engines/training.ts";
import { workouts } from "../src/server/workouts.ts";
import { matches } from "../src/validation/training.ts";
import { workout } from "../src/validation/workouts.ts";

const origin = "http://localhost:3000";
const at = "2026-01-01T18:00:00Z";
const start = "2026-01-01T16:00:00Z";
const sample = workout.parse({
	id: randomUUID(),
	kind: "strength",
	startedAt: start,
	minutes: 60,
	rpe: 0,
	sets: [
		{
			exercise: "Supino",
			kg: 80,
			reps: 1,
			warmup: false,
			muscle: "chest",
			secondary: "arms",
			rir: 0,
		},
		{ exercise: "Supino", kg: 60, reps: 6, warmup: false, muscle: "chest" },
		{ exercise: "Supino", kg: 120, reps: 1, warmup: true },
	],
});
const apple = {
	source: "apple",
	key: "test-session",
	day: "2026-01-01",
	start,
	seconds: 3500,
	label: "Treino de força",
	kind: "strength",
} as const;

test("muscular, PR and modality calculations preserve warmups, missing observations and units", () => {
	const result = trainingSummary([sample], Date.parse(at));
	expect(result.records[0]).toEqual({
		exercise: "Supino",
		kg: 80,
		one: 80,
		estimate: 72,
	});
	expect(result.regions.get("chest")).toMatchObject({
		sets: 2,
		unweighted: true,
		jiu: 0,
	});
	expect(result.regions.get("arms")?.residual).toBeCloseTo(
		0.75 * 2 ** (-1 / 24),
	);
	expect(result.loads.strength).toEqual({ count: 1, srpe: 0, rated: 1 });
	expect(trainingSummary([sample], Date.parse(start)).records).toEqual([]);
	const previous = workout.parse({
		...sample,
		id: randomUUID(),
		startedAt: "2025-12-31T16:00:00Z",
		sets: [{ exercise: "supino", kg: 80, reps: 5, warmup: false }],
	});
	const future = workout.parse({
		...previous,
		id: randomUUID(),
		startedAt: at,
	});
	if (sample.kind !== "strength") throw Error();
	expect(relativeVolumes(sample, [previous, future])).toEqual([
		{ exercise: "Supino", volume: 440, ratio: 1.1 },
	]);
	expect(relativeVolumes(sample, [future])[0]?.ratio).toBeNull();

	expect(matches(apple, sample, "2026-01-01")).toBe(true);
	expect(
		matches({ ...apple, start: "2026-01-01T18:00:00Z" }, sample, "2026-01-01"),
	).toBe(false);
});

test("Apple extracts workout intervals, ignores health samples and deduplicates the same export", async () => {
	const entry =
		'<Workout workoutActivityType="HKWorkoutActivityTypeTraditionalStrengthTraining" sourceName="synthetic" startDate="2026-01-01 13:00:00 -0300" endDate="2026-01-01 14:00:00 -0300"/>';
	const xml = new Blob([
		`<?xml version="1.0"?><!DOCTYPE HealthData [<!ELEMENT HealthData ANY>]><HealthData><Record value="secret-fixture"/>${entry}${entry}</HealthData>`,
	]);
	const imports = await appleWorkouts(xml);
	expect(imports).toHaveLength(1);
	expect(imports[0]).toMatchObject({
		source: "apple",
		day: "2026-01-01",
		start: new Date(start).toISOString(),
		seconds: 3600,
		kind: "strength",
	});
	expect(JSON.stringify(imports)).not.toContain("secret-fixture");
	await expect(
		appleWorkouts(
			new Blob([
				'<!DOCTYPE HealthData SYSTEM "https://example.invalid"><HealthData/>',
			]),
		),
	).rejects.toThrow();
});

const files = [
	"001_foundation",
	"002_lab",
	"003_checkins",
	"004_workouts",
	"005_training_history",
];
const schema = (
	await Promise.all(
		files.map((file) => readFile(`migrations/${file}.sql`, "utf8")),
	)
).join("\n");
function connect(pg: PGlite, admin = false): Database {
	return (id, work) =>
		pg.transaction(async (tx) => {
			if (!admin) await tx.query("SET LOCAL ROLE health_app");
			await tx.query("SELECT set_config('health.owner',$1,true)", [id]);
			const q: Query = async <T>(sql: string, params?: unknown[]) =>
				(await tx.query<T>(sql, params)).rows;
			return work(q);
		});
}
test("reconciles and unlinks each source without duplicating the manual workout, retains edits and restores backup", async () => {
	const pg = new PGlite(),
		dest = new PGlite(),
		owner = randomUUID(),
		other = randomUUID();
	const db = connect(pg);
	function request(method: string, body?: unknown, id = owner) {
		return workouts(
			new Request(origin, {
				method,
				headers: { "content-type": "application/json", origin },
				body: body === undefined ? undefined : JSON.stringify(body),
			}),
			db,
			async () => id,
			new Date(at),
		);
	}
	try {
		await pg.exec(schema);
		vi.stubEnv("APP_ORIGIN", origin);
		vi.stubEnv("ENABLE_NEON_DB", "false");
		expect((await request("POST", sample)).status).toBe(200);
		const before = await (await request("GET")).json();
		const edited = { ...sample, minutes: 55 };
		expect(
			(
				await request("PATCH", {
					category: "edit",
					value: edited,
					previous: before.originals[sample.id],
				})
			).status,
		).toBe(200);
		expect(
			(
				await request("PATCH", {
					category: "edit",
					value: { ...edited, minutes: 56 },
					previous: before.originals[sample.id],
				})
			).status,
		).toBe(409);
		expect(
			(
				await request("PATCH", {
					category: "template",
					key: randomUUID(),
					value: { name: "Treino A", workout: edited },
				})
			).status,
		).toBe(200);
		const batch = [apple, { ...apple, key: "second" }].map((value) => ({
			category: "import",
			value,
		}));
		expect((await request("PATCH", batch)).status).toBe(200);
		expect((await request("PATCH", batch)).status).toBe(200);
		const assignment = {
			category: "link",
			key: "apple:test-session",
			value: sample.id,
		};
		expect((await request("PATCH", assignment)).status).toBe(200);
		expect((await request("PATCH", assignment)).status).toBe(200);
		expect(
			(await request("PATCH", { ...assignment, key: "apple:second" })).status,
		).toBe(409);
		expect((await request("PATCH", assignment, other)).status).toBe(404);
		const job = randomUUID();
		await db(owner, async (q) => {
			await q(
				"INSERT INTO health.sync_jobs(owner_id,id,provider,batch_id,digest,state,accepted,duplicates) VALUES($1,$2,'garmin','synthetic-training',$3,'done',1,0)",
				[owner, job, "1".repeat(64)],
			);
			for (const [idx, [day, payload]] of [
				["2026-01-01", [{ activityId: 42, duration: 3300 }]],
				[
					"2026-01-02",
					[
						{
							activityId: 43,
							activityName: "Jiu-Jitsu No-Gi",
							duration: 3600,
							averageHR: 148,
							distance: 0,
						},
					],
				],
			].entries()) {
				await q(
					"INSERT INTO health.raw_records(owner_id,id,job_id,source,kind,external_id,revision,digest,payload) VALUES($1,$2,$3,'garmin','activities',$4,1,$5,$6)",
					[
						owner,
						randomUUID(),
						job,
						day,
						String(idx + 2).repeat(64),
						JSON.stringify(payload),
					],
				);
			}
		});
		const garmin = { category: "link", key: "garmin:42", value: sample.id };
		expect((await request("PATCH", garmin)).status).toBe(200);
		const list = await (await request("GET")).json();
		expect(list.items).toEqual([edited]);
		expect(list.imports).toHaveLength(4);
		expect(list.imports).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					source: "garmin",
					key: "42",
					label: "Atividade Garmin",
				}),
				expect.objectContaining({
					source: "garmin",
					key: "43",
					label: "Jiu-Jitsu No-Gi",
					avgHr: 148,
					distanceM: 0,
				}),
			]),
		);
		expect(list.links["garmin:42"]).toBe(sample.id);
		expect(list.templates[0].name).toBe("Treino A");
		expect(list.links["apple:test-session"]).toBe(sample.id);
		expect(
			(await request("PATCH", { ...assignment, value: null })).status,
		).toBe(200);
		const after = await (await request("GET")).json();
		expect(after.links["apple:test-session"]).toBeNull();
		expect(after.imports).toEqual(list.imports);
		expect(after.links["garmin:42"]).toBe(sample.id);
		await dest.exec(schema);
		const key = randomBytes(32);
		const bytes = await db(owner, (q) => backup(q, owner, key));
		expect(decrypt(bytes, key, owner).version).toBe(5);
		const restored = connect(dest, true);
		await restored(owner, (q) => restore(q, owner, key, bytes));
		expect(
			decrypt(await restored(owner, (q) => backup(q, owner, key)), key, owner),
		).toEqual(decrypt(bytes, key, owner));
	} finally {
		vi.unstubAllEnvs();
		await pg.close();
		await dest.close();
	}
}, 30000);
