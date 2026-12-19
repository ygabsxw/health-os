import type {
	Food,
	FoodRecord,
	MealInput,
	Nutrients,
	SweatRecord,
} from "../validation/nutrition.ts";

export const nutrientKeys = [
	"kcal",
	"protein",
	"carbs",
	"fat",
	"fiber",
	"sodium",
	"calcium",
	"iron",
	"potassium",
	"vitaminC",
] as const;
export function scalePortion(per100: Nutrients, grams: number): Nutrients {
	return Object.fromEntries(
		Object.entries(per100).map(([key, value]) => [
			key,
			value == null ? null : (value * grams) / 100,
		]),
	) as Nutrients;
}

export function snapshotItem(
	item: MealInput["items"][number],
	food: FoodRecord,
) {
	const snapshot: Food = {
		name: food.name,
		...(food.serving ? { serving: { ...food.serving } } : {}),
		...(food.aliases ? { aliases: food.aliases } : {}),
		source: food.source,
		per100: { ...food.per100 },
	};
	return { ...item, snapshot };
}

export function allNutrients(items: { grams: number; snapshot: Food }[]) {
	const scaled = items.map((item) =>
		scalePortion(item.snapshot.per100, item.grams),
	);
	return nutrientKeys
		.filter(
			(key) =>
				["kcal", "protein", "carbs", "fat"].includes(key) ||
				scaled.some((values) => values[key] != null),
		)
		.map((key) => {
			const known = scaled.flatMap((values) =>
				values[key] == null ? [] : [values[key]],
			);
			return {
				key,
				amount: known.length
					? known.reduce((sum, value) => sum + value, 0)
					: null,
				missing: items.length - known.length,
			};
		});
}

export function sumPortions(items: { grams: number; snapshot: Food }[]) {
	return allNutrients(items).filter(
		(
			item,
		): item is typeof item & { key: "kcal" | "protein" | "fat" | "carbs" } =>
			["kcal", "protein", "fat", "carbs"].includes(item.key),
	);
}
export function recipePortions<T extends { grams: number }>(
	items: readonly T[],
	yieldServings: number,
	servings: number,
): T[] {
	return items.map((item) => ({
		...item,
		grams: (item.grams * servings) / yieldServings,
	}));
}

export function nutrientUnit(key: keyof Nutrients) {
	return key === "kcal"
		? "kcal"
		: ["protein", "carbs", "fat", "fiber"].includes(key)
			? "g"
			: "mg";
}
export function sweatRate(
	s: Pick<SweatRecord, "minutes" | "before" | "after" | "drink" | "urine">,
) {
	const liters = s.before - s.after + (s.drink - s.urine) / 1000;
	return liters < 0 || s.minutes <= 0 ? null : (liters * 60) / s.minutes;
}
