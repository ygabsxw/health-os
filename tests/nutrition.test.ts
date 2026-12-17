import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, vi } from "vitest";
import { backup, decrypt, restore } from "../scripts/backup.ts";
import { publicFoods } from "../src/data/foods.ts";
import type { Database, Query } from "../src/db/connection.ts";
import { scalePortion, sumPortions } from "../src/engines/nutrition.ts";
import { nutrition } from "../src/server/nutrition.ts";
import { waterGoalId } from "../src/validation/nutrition.ts";

const origin = "http://localhost:3000";
const values = { kcal: 200, protein: 10, carbs: null, fat: 0 };
const food = {
	name: "Alimento sintético",
	source: "Rótulo de teste",
	per100: values,
};

test("scales portions without rounding or imputing missing nutrients", () => {
	expect(scalePortion(values, 75)).toEqual({
		kcal: 150,
		protein: 7.5,
		carbs: null,
		fat: 0,
	});
	const items = [
		{ grams: 75, snapshot: food },
		{ grams: 130, snapshot: { ...food, per100: { ...values, carbs: 20 } } },
	];
	expect(sumPortions(items)).toEqual([
		{ key: "kcal", amount: 410, missing: 0 },
		{ key: "protein", amount: 20.5, missing: 0 },
		{ key: "carbs", amount: 26, missing: 1 },
		{ key: "fat", amount: 0, missing: 0 },
	]);
});

const migrations = [
	"001_foundation",
	"002_lab",
	"003_checkins",
	"004_workouts",
	"005_training_history",
	"006_nutrition",
	"007_nutrition_tools",
];
const schema = (
	await Promise.all(
		migrations.map((file) => readFile(`migrations/${file}.sql`, "utf8")),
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

test("owner-scoped meal snapshots survive catalog edits, repeat submissions and backup restore", async () => {
	const pg = new PGlite(),
		dest = new PGlite(),
		owner = randomUUID(),
		other = randomUUID();
	const db = connect(pg),
		now = new Date("2026-01-04T15:00:00Z");
	const foodId = randomUUID(),
		mealId = randomUUID();
	const foodCommand = { kind: "food", id: foodId, previous: 0, value: food };
	const mealCommand = {
		kind: "meal",
		id: mealId,
		previous: 0,
		value: {
			name: "Almoço",
			day: "2026-01-04",
			items: [{ foodId, foodRevision: 1, grams: 75 }],
		},
	};
	function send(body?: object, id: string | null = owner, from = origin) {
		return nutrition(
			new Request(
				origin,
				body
					? {
							method: "POST",
							headers: { origin: from, "content-type": "application/json" },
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
		vi.stubEnv("APP_TIMEZONE", "America/Sao_Paulo");
		vi.stubEnv("ENABLE_NEON_DB", "false");
		expect((await send(undefined, null)).status).toBe(401);
		expect(
			(await send(foodCommand, owner, "https://example.invalid")).status,
		).toBe(403);
		expect((await send(foodCommand)).status).toBe(200);
		expect((await send(mealCommand, other)).status).toBe(409);
		expect((await send(mealCommand)).status).toBe(200);
		expect((await (await send(mealCommand)).json()).record.revision).toBe(1);
		const updated = {
			...foodCommand,
			previous: 1,
			value: { ...food, per100: { ...values, kcal: 240 } },
		};
		expect((await (await send(updated)).json()).record.revision).toBe(2);
		expect(
			(
				await send({
					...updated,
					previous: 0,
					value: { ...food, name: "Conflito" },
				})
			).status,
		).toBe(409);
		const diary = await (await send()).json();
		expect(diary.meals).toHaveLength(1);
		expect(diary.meals[0].items[0].snapshot.per100.kcal).toBe(200);
		expect(diary.foods[0].per100.kcal).toBe(240);
		const edit = {
			...mealCommand,
			previous: 1,
			value: {
				...mealCommand.value,
				items: [{ foodId, foodRevision: 1, grams: 150 }],
			},
		};
		expect((await (await send(edit)).json()).record).toMatchObject({
			revision: 2,
			items: [{ grams: 150, snapshot: { per100: { kcal: 200 } } }],
		});
		expect((await (await send(undefined, other)).json()).foods).toEqual([]);

		const base = publicFoods.find((item) => item.name === "Banana crua");
		if (!base) throw Error();
		expect(base.per100).toEqual({
			kcal: 89,
			protein: 1.09,
			carbs: 22.84,
			fat: 0.33,
		});
		const recipe = {
			kind: "recipe",
			id: randomUUID(),
			previous: 0,
			value: {
				name: "Receita de teste",
				servings: 4,
				items: [{ foodId: base.id, foodRevision: 1, grams: 200 }],
			},
		};
		expect((await send(recipe)).status).toBe(200);
		expect(
			(
				await send({
					kind: "waterGoal",
					id: waterGoalId,
					previous: 0,
					value: { amount: 1800 },
				})
			).status,
		).toBe(200);
		const water = {
			kind: "water",
			id: randomUUID(),
			previous: 0,
			value: { day: "2026-01-04", time: "10:30", amount: 300 },
		};
		expect((await send(water)).status).toBe(200);
		expect(
			(
				await send({
					...water,
					previous: 1,
					value: { ...water.value, amount: 450 },
				})
			).status,
		).toBe(200);
		const creatine = {
			kind: "creatine",
			id: randomUUID(),
			previous: 0,
			value: { day: "2026-01-03", time: "09:15", amount: 0 },
		};
		expect((await send(creatine)).status).toBe(200);
		const records = await (await send()).json();
		expect(records.recipes[0].items[0].snapshot.per100).toEqual(base.per100);
		expect(records.waterGoal.amount).toBe(1800);
		expect(records.habits).toHaveLength(2);
		expect(records.habits).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ kind: "water", amount: 450, revision: 2 }),
				expect.objectContaining({ kind: "creatine", amount: 0 }),
			]),
		);
		vi.stubEnv("ENABLE_NEON_DB", "true");
		vi.stubEnv("ALLOW_REMOTE_HEALTH", "false");
		expect((await send({ ...mealCommand, id: randomUUID() })).status).toBe(403);
		await dest.exec(schema);
		const key = randomBytes(32);
		const original = await db(owner, (q) => backup(q, owner, key));
		expect(decrypt(original, key, owner).version).toBe(6);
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
