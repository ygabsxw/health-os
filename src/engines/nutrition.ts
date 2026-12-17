import type {
	Food,
	FoodRecord,
	MealInput,
	Nutrients,
} from "../validation/nutrition.ts";

export const nutrientKeys = ["kcal", "protein", "carbs", "fat"] as const;
export function scalePortion(per100: Nutrients, grams: number): Nutrients {
	return {
		kcal: per100.kcal === null ? null : (per100.kcal * grams) / 100,
		protein: per100.protein === null ? null : (per100.protein * grams) / 100,
		carbs: per100.carbs === null ? null : (per100.carbs * grams) / 100,
		fat: per100.fat === null ? null : (per100.fat * grams) / 100,
	};
}

export function snapshotItem(
	item: MealInput["items"][number],
	food: FoodRecord,
) {
	const snapshot: Food = {
		name: food.name,
		source: food.source,
		per100: { ...food.per100 },
	};
	return { ...item, snapshot };
}

export function sumPortions(items: { grams: number; snapshot: Food }[]) {
	const scaled = items.map((item) =>
		scalePortion(item.snapshot.per100, item.grams),
	);
	return nutrientKeys.map((key) => {
		const known = scaled.flatMap((values) =>
			values[key] === null ? [] : [values[key]],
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
