import { z } from "zod";

export const nutrientLabels = {
	kcal: "Calorias",
	protein: "Proteínas",
	carbs: "Carboidratos",
	fat: "Gorduras",
	fiber: "Fibras",
	sodium: "Sódio",
	calcium: "Cálcio",
	iron: "Ferro",
	potassium: "Potássio",
	vitaminC: "Vitamina C",
};
const mineral = z.number().min(0).max(100000).nullable().optional();
const macro = z.number().min(0).max(100).nullable();
export const nutrients = z.strictObject({
	kcal: z.number().min(0).max(1000).nullable(),
	protein: macro,
	carbs: macro,
	fat: macro,
	fiber: macro.optional(),
	sodium: mineral,
	calcium: mineral,
	iron: mineral,
	potassium: mineral,
	vitaminC: mineral,
});
export type Nutrients = z.infer<typeof nutrients>;
export const food = z
	.strictObject({
		name: z.string().trim().min(1).max(100),
		source: z.string().trim().min(1).max(120),
		per100: nutrients,
		aliases: z.string().trim().max(180).optional(),
		serving: z
			.strictObject({
				name: z.string().trim().min(1).max(40),
				grams: z.number().positive().max(10000),
			})
			.optional(),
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
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const meal = z.strictObject({
	name: z.string().trim().min(1).max(80),
	day: z.iso.date(),
	time: clock.optional(),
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
	time: clock,
	note: z.string().trim().max(300).optional(),
};
const water = z.strictObject({
	...habitTime,
	amount: z.int().min(1).max(10000),
});
const creatine = z.strictObject({
	...habitTime,
	reminder: clock.optional(),
	amount: z.number().min(0).max(100),
});
const supplement = z.strictObject({
	...habitTime,
	name: z.string().trim().min(1).max(60),
	unit: z.string().trim().min(1).max(20),
	amount: z.number().min(0).max(100000),
	reminder: clock.optional(),
});
const weight = z.number().positive().max(500);
const volume = z.number().min(0).max(30000);
const sweat = z.strictObject({
	...habitTime,
	activity: z.string().trim().min(1).max(80),
	environment: z.string().trim().max(80),
	minutes: z.number().positive().max(1440),
	before: weight,
	after: weight,
	drink: volume,
	urine: volume,
});
const waterGoal = z.strictObject({
	shortcuts: z.array(z.int().positive().max(10000)).min(1).max(4).optional(),
	amount: z.int().min(0).max(10000),
});
export const waterGoalId = "5b2ba83f-74d1-4a17-a72d-4663bf78f06a";
const identity = { id: z.uuid(), previous: z.int().min(0).max(2147483646) };
export const nutritionCommand = z.discriminatedUnion("kind", [
	z.strictObject({
		kind: z.literal("remove"),
		...identity,
		value: z.strictObject({
			target: z.enum([
				"meal",
				"recipe",
				"water",
				"creatine",
				"supplement",
				"sweat",
			]),
		}),
	}),
	z.strictObject({
		kind: z.literal("supplement"),
		...identity,
		value: supplement,
	}),
	z.strictObject({ kind: z.literal("sweat"), ...identity, value: sweat }),
	z.strictObject({
		kind: z.literal("favorite"),
		...identity,
		value: z.strictObject({ active: z.boolean() }),
	}),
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
type Saved = { id: string; revision: number };
export type FavoriteRecord = Saved & { active: boolean };
export type SweatRecord = Saved & z.infer<typeof sweat>;
export type HabitRecord = Saved &
	(
		| (z.infer<typeof water> & { kind: "water" })
		| (z.infer<typeof creatine> & { kind: "creatine" })
		| (z.infer<typeof supplement> & { kind: "supplement" })
	);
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
	advanced?: boolean;
	history?: MealRecord[];
	favorites?: FavoriteRecord[];
	sweat?: SweatRecord[];
	goals?: Partial<Record<keyof Nutrients, number | null>> & {
		waterMl?: number;
	};
	recipes?: RecipeRecord[];
	habits?: HabitRecord[];
	waterGoal?: WaterGoalRecord | null;
};
