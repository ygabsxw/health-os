import type { FoodRecord } from "../validation/nutrition.ts";

// Snapshot of the USDA SR Legacy CSV, April 2018 release. Keep these IDs and values immutable.
export const publicFoods: readonly FoodRecord[] = [
	{
		id: "6fe5d49d-ca9d-5b27-bc65-7f0b6ab98c13",
		revision: 1,
		name: "Arroz branco cozido (grão longo)",
		source: "USDA FoodData Central · SR Legacy · FDC 168878 · CC0 1.0",
		per100: {
			kcal: 130.0,
			protein: 2.69,
			fat: 0.28,
			carbs: 28.17,
		},
	},
	{
		id: "caf4de5e-17e5-5450-b2cd-a6b59be10dc9",
		revision: 1,
		name: "Brócolis cozido sem sal",
		source: "USDA FoodData Central · SR Legacy · FDC 169967 · CC0 1.0",
		per100: {
			kcal: 35.0,
			protein: 2.38,
			fat: 0.41,
			carbs: 7.18,
		},
	},
	{
		id: "ac5f0dd4-d156-5ec7-b9bf-715630ad7dc9",
		revision: 1,
		name: "Peito de frango assado (só carne)",
		source: "USDA FoodData Central · SR Legacy · FDC 171477 · CC0 1.0",
		per100: {
			kcal: 165.0,
			protein: 31.02,
			fat: 3.57,
			carbs: 0.0,
		},
	},
	{
		id: "b8b7ce7e-856b-5957-a5a1-ee9a01f23919",
		revision: 1,
		name: "Maçã crua com casca",
		source: "USDA FoodData Central · SR Legacy · FDC 171688 · CC0 1.0",
		per100: {
			kcal: 52.0,
			protein: 0.26,
			fat: 0.17,
			carbs: 13.81,
		},
	},
	{
		id: "f1a541ba-3a4c-5371-ba9b-f4d7af973e74",
		revision: 1,
		name: "Ovo inteiro cozido",
		source: "USDA FoodData Central · SR Legacy · FDC 173424 · CC0 1.0",
		per100: {
			kcal: 155.0,
			protein: 12.58,
			fat: 10.61,
			carbs: 1.12,
		},
	},
	{
		id: "76e680ab-158d-561b-8e2f-99e5c43060c7",
		revision: 1,
		name: "Feijão preto cozido sem sal",
		source: "USDA FoodData Central · SR Legacy · FDC 173735 · CC0 1.0",
		per100: {
			kcal: 132.0,
			protein: 8.86,
			fat: 0.54,
			carbs: 23.71,
		},
	},
	{
		id: "8efea28f-a3ea-5772-95e3-2df4285856ea",
		revision: 1,
		name: "Banana crua",
		source: "USDA FoodData Central · SR Legacy · FDC 173944 · CC0 1.0",
		per100: {
			kcal: 89.0,
			protein: 1.09,
			fat: 0.33,
			carbs: 22.84,
		},
	},
];
