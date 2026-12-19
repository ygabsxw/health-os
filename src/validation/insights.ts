import { z } from "zod";

export const diaryInput = z.strictObject({
	day: z.iso.date(),
	previous: z.int().min(0).max(2147483646),
	text: z.string().trim().max(2000),
	caffeineMg: z.int().min(0).max(5000).nullable(),
	rest: z.boolean(),
});
export type DiaryInput = z.infer<typeof diaryInput>;
export type DiaryEntry = Omit<DiaryInput, "previous"> & { revision: number };
export type ReportDay = {
	day: string;
	logged?: boolean;
	modalities?: string[];
	strengthBests?: { exercise: string; kg: number; previous: number | null }[];
	strain?: number | null;
	volumeKg?: number | null;
	workingSets?: number | null;
	battery?: number | null;
	weightKg?: number | null;
	waistCm?: number | null;
	bodyFatPct?: number | null;
	sleepMinutes: number | null;
	energy: number | null;
	fatigue: number | null;
	recovery: number | null;
	workouts: number | null;
	srpe: number | null;
	calories: number | null;
	mealCount: number;
	incompleteCalories: boolean;
	waterMl: number | null;
	creatineG: number | null;
	entry: DiaryEntry | null;
};
export type InsightsReport = {
	today: string;
	end: string;
	days: 7 | 30;
	entries: ReportDay[];
	ready: boolean;
	canSave: boolean;
};
