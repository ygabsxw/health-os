import { z } from "zod";
import { publicFoods } from "../data/foods.ts";
import type { Database, Query } from "../db/connection.ts";
import { canonical } from "../db/records.ts";
import { profile } from "../db/settings.ts";
import { localDay, shift } from "../engines/contracts.ts";
import { snapshotItem } from "../engines/nutrition.ts";
import { readBody } from "../validation/batches.ts";
import {
	type Food,
	type FoodRecord,
	type HabitRecord,
	type MealRecord,
	type NutritionCommand,
	nutritionCommand,
	type RecipeRecord,
	type WaterGoalRecord,
} from "../validation/nutrition.ts";
import { maySave, zone } from "./lab.ts";
import { HttpError, limiter, trustedRequest } from "./security.ts";

const limit = limiter(60);
function json(body: object, status = 200) {
	return Response.json(body, {
		status,
		headers: { "Cache-Control": "private, no-store" },
	});
}
async function save(q: Query, owner: string, input: NutritionCommand) {
	const { id, previous, value } = input;
	const kind = input.kind === "remove" ? input.value.target : input.kind;
	await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
		`${owner}:nutrition:${kind}:${id}`,
	]);
	const [current] = await q<{
		revision: number;
		body: object;
		day: string | null;
	}>(
		"SELECT revision,body,day::text FROM health.nutrition_history WHERE id=$1 AND kind=$2 ORDER BY revision DESC LIMIT 1",
		[id, kind],
	);
	let body: object = value;
	if (input.kind === "remove") {
		if (!current) throw new HttpError(409);
		body = { removed: true };
	} else if (current && "removed" in current.body) throw new HttpError(409);
	if (
		input.kind === "favorite" &&
		!publicFoods.some((food) => food.id === id)
	) {
		const [found] = await q(
			"SELECT 1 FROM health.nutrition_history WHERE kind='food' AND id=$1 LIMIT 1",
			[id],
		);
		if (!found) throw new HttpError(409);
	}
	if (input.kind === "food" && publicFoods.some((food) => food.id === id))
		throw new HttpError(409);
	if (input.kind === "meal" || input.kind === "recipe") {
		const refs = input.value.items;
		const foods = await q<{ id: string; revision: number; body: Food }>(
			`
   SELECT n.id,n.revision,n.body FROM health.nutrition_history n
   JOIN (SELECT DISTINCT * FROM unnest($1::uuid[],$2::int[]) AS r(id,revision)) r USING(id,revision)
   WHERE n.kind='food'`,
			[refs.map((item) => item.foodId), refs.map((item) => item.foodRevision)],
		);
		body = {
			...input.value,
			items: refs.map((item) => {
				const sharing = publicFoods.find(
					(food) =>
						food.id === item.foodId && food.revision === item.foodRevision,
				);
				if (sharing) return snapshotItem(item, sharing);
				const food = foods.find(
					(entry) =>
						entry.id === item.foodId && entry.revision === item.foodRevision,
				);
				if (!food) throw new HttpError(409);
				return snapshotItem(item, {
					...food.body,
					id: food.id,
					revision: food.revision,
				});
			}),
		};
	}
	const encoded = canonical(body);
	if (current && canonical(current.body) === encoded)
		return { ...body, id, revision: current.revision };
	if ((current?.revision ?? 0) !== previous) throw new HttpError(409);
	const revision = previous + 1;
	await q(
		"INSERT INTO health.nutrition_history(owner_id,kind,id,revision,day,body) VALUES($1,$2,$3,$4,$5,$6)",
		[
			owner,
			kind,
			id,
			revision,
			input.kind === "remove"
				? current?.day
				: "day" in input.value
					? input.value.day
					: null,
			encoded,
		],
	);
	return { ...body, id, revision };
}
export async function nutrition(
	request: Request,
	db: Database,
	session: () => Promise<string | null>,
	now = new Date(),
) {
	try {
		const owner = await session();
		if (!owner) throw new HttpError(401);
		limit();
		const today = localDay(now, zone());
		if (request.method === "GET") {
			const url = new URL(request.url);
			const selected = z.iso.date().parse(url.searchParams.get("day") ?? today);
			if (
				selected < "1900-01-01" ||
				selected > today ||
				[...url.searchParams.keys()].some((key) => key !== "day")
			)
				throw new HttpError(400);
			return json(
				await db(owner, async (q) => {
					const [schema] = await q(
						"SELECT to_regclass('health.nutrition_history') IS NOT NULL AS ready, to_regclass('health.nutrition_habit_days') IS NOT NULL AS tools, to_regclass('health.nutrition_activity_days') IS NOT NULL AS advanced",
					);
					const ready = !!schema?.ready;
					if (!ready)
						return {
							today,
							ready,
							canSave: false,
							foods: [],
							meals: [],
							tools: false,
							recipes: [],
							habits: [],
							waterGoal: null,
						};
					const foodRows = await q<{
						id: string;
						revision: number;
						body: Food;
					}>(`SELECT * FROM (
     SELECT DISTINCT ON(id) id,revision,body FROM health.nutrition_history WHERE kind='food' ORDER BY id,revision DESC
    ) foods ORDER BY lower(body->>'name'),id`);
					// A newer revision can move a meal to a different day. Suppress the old entry.
					const mealRows = await q<{
						id: string;
						revision: number;
						body: Omit<MealRecord, "id" | "revision">;
					}>(
						`
     SELECT n.id,n.revision,n.body FROM health.nutrition_history n
     WHERE n.kind='meal' AND n.day BETWEEN $1 AND $2 AND NOT (n.body ? 'removed')
     AND NOT EXISTS (SELECT 1 FROM health.nutrition_history later
      WHERE later.owner_id=n.owner_id AND later.kind=n.kind AND later.id=n.id AND later.revision>n.revision)
     ORDER BY n.day DESC,n.created_at DESC,n.id`,
						[shift(selected, -6), selected],
					);
					const foods: FoodRecord[] = foodRows.map((row) => ({
						...row.body,
						id: row.id,
						revision: row.revision,
					}));
					const meals: MealRecord[] = mealRows.map((row) => ({
						...row.body,
						id: row.id,
						revision: row.revision,
					}));
					const tools = !!schema?.tools;
					const extras = tools
						? await q<{
								id: string;
								kind: string;
								revision: number;
								body: object;
							}>(
								`
                     SELECT n.id,n.kind,n.revision,n.body FROM health.nutrition_history n
                     WHERE (n.kind IN ('recipe','waterGoal','favorite') OR (n.kind IN ('water','creatine','supplement','sweat') AND n.day BETWEEN $1 AND $2))
                     AND NOT (n.body ? 'removed') AND NOT EXISTS (SELECT 1 FROM health.nutrition_history later
                      WHERE later.owner_id=n.owner_id AND later.kind=n.kind AND later.id=n.id AND later.revision>n.revision)
                     ORDER BY n.created_at DESC,n.id`,
								[shift(selected, -89), selected],
							)
						: [];
					const recipes = extras
						.filter((row) => row.kind === "recipe")
						.map((row) => ({
							...row.body,
							id: row.id,
							revision: row.revision,
						})) as RecipeRecord[];
					const habits = extras
						.filter(
							(row) =>
								row.kind === "water" ||
								row.kind === "creatine" ||
								row.kind === "supplement",
						)
						.map((row) => ({
							...row.body,
							kind: row.kind,
							id: row.id,
							revision: row.revision,
						})) as HabitRecord[];
					const records = (kind: string) =>
						extras
							.filter((row) => row.kind === kind)
							.map(({ body, id, revision }) => ({ ...body, id, revision }));
					const { protein, carbs, fat, caloriesKcal, waterMl } = (
						await profile(q)
					).goals;
					const goal = extras.find((row) => row.kind === "waterGoal");
					const waterGoal = goal
						? ({
								...goal.body,
								id: goal.id,
								revision: goal.revision,
							} as WaterGoalRecord)
						: null;
					return {
						today,
						ready,
						tools,
						canSave: maySave(),
						foods,
						advanced: !!schema?.advanced,
						favorites: records("favorite"),
						sweat: records("sweat"),
						goals: { protein, carbs, fat, kcal: caloriesKcal, waterMl },
						meals: meals.filter((item) => item.day === selected),
						history: meals.filter((item) => item.day !== selected),
						recipes,
						habits,
						waterGoal,
					};
				}),
			);
		}
		if (request.method !== "POST") throw new HttpError(405);
		if (!trustedRequest(request) || !maySave() || new URL(request.url).search)
			throw new HttpError(403);
		const input = nutritionCommand.parse(await readBody(request, 16384));
		if (
			"day" in input.value &&
			(input.value.day > today || input.value.day < "1900-01-01")
		)
			throw new HttpError(400);
		return json({ record: await db(owner, (q) => save(q, owner, input)) });
	} catch (error) {
		return json(
			{ error: "unavailable" },
			error instanceof HttpError
				? error.status
				: error instanceof z.ZodError
					? 400
					: 503,
		);
	}
}
