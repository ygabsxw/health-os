import { z } from "zod";
export const questions = {
	energy: "Energia",
	fatigue: "Fadiga",
	stress: "Estresse",
	soreness: "Dor muscular",
};
const rating = z.int().min(0).max(10);
export const scores = z.strictObject({
	energy: rating,
	fatigue: rating,
	stress: rating,
	soreness: rating,
});
export const entry = scores.extend({
	day: z.iso.date(),
	revision: z.int().min(0).max(2147483646),
});
export type Entry = z.infer<typeof entry>;
export type Scores = z.infer<typeof scores>;
