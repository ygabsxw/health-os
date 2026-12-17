import { z } from "zod";

export const nutrientLabels = {
	kcal: "Calorias",
	protein: "Proteínas",
	carbs: "Carboidratos",
	fat: "Gorduras",
};
const macro = z.number().min(0).max(100).nullable();
export const nutrients = z.strictObject({
	kcal: z.number().min(0).max(1000).nullable(),
	protein: macro,
	carbs: macro,
	fat: macro,
});
export type Nutrients = z.infer<typeof nutrients>;
export const food = z
	.strictObject({
		name: z.string().trim().min(1).max(100),
		source: z.string().trim().min(1).max(120),
		per100: nutrients,
	})
	.refine((value) =>
		Object.values(value.per100).some((amount) => amount !== null),
	);
export type Food = z.infer<typeof food>;
const reference = z.strictObject({
	foodId: z.uuid(),
	foodRevision: z.int().positive(),
	grams: z.number().min(0.000001).max(10000),
});
export const meal = z.strictObject({
	name: z.string().trim().min(1).max(80),
	day: z.iso.date(),
	items: z.array(reference).min(1).max(40),
});
export type MealInput = z.infer<typeof meal>;
const recipe = z.strictObject({
	name: z.string().trim().min(1).max(80),
	servings: z.int().min(1).max(100),
	items: z.array(reference).min(1).max(40),
});
const habitTime = {
	day: z.iso.date(),
	time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
};
const water = z.strictObject({
	...habitTime,
	amount: z.int().min(1).max(10000),
});
const creatine = z.strictObject({
	...habitTime,
	amount: z.number().min(0).max(100),
});
const waterGoal = z.strictObject({ amount: z.int().min(0).max(10000) });
export const waterGoalId = "5b2ba83f-74d1-4a17-a72d-4663bf78f06a";
const identity = { id: z.uuid(), previous: z.int().min(0).max(2147483646) };
export const nutritionCommand = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("food"), ...identity, value: food }),
	z.strictObject({ kind: z.literal("meal"), ...identity, value: meal }),
	z.strictObject({ kind: z.literal("recipe"), ...identity, value: recipe }),
	z.strictObject({ kind: z.literal("water"), ...identity, value: water }),
	z.strictObject({ kind: z.literal("creatine"), ...identity, value: creatine }),
	z.strictObject({
		kind: z.literal("waterGoal"),
		...identity,
		id: z.literal(waterGoalId),
		value: waterGoal,
	}),
]);
export type NutritionCommand = z.infer<typeof nutritionCommand>;
export type FoodRecord = Food & { id: string; revision: number };
export type MealRecord = Omit<MealInput, "items"> & {
	id: string;
	revision: number;
	items: (MealInput["items"][number] & { snapshot: Food })[];
};
export type RecipeRecord = Omit<z.infer<typeof recipe>, "items"> &
	Pick<MealRecord, "id" | "revision" | "items">;
export type HabitRecord = (z.infer<typeof water> | z.infer<typeof creatine>) & {
	kind: "water" | "creatine";
	id: string;
	revision: number;
};
export type WaterGoalRecord = z.infer<typeof waterGoal> & {
	id: string;
	revision: number;
};
export type NutritionLibrary = {
	today: string;
	ready: boolean;
	canSave: boolean;
	foods: FoodRecord[];
	meals: MealRecord[];
	tools?: boolean;
	recipes?: RecipeRecord[];
	habits?: HabitRecord[];
	waterGoal?: WaterGoalRecord | null;
};
