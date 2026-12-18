import { z } from "zod";

export const userSettingsGoals = z.strictObject({
	sleepMinutes: z.number().int().min(300).max(720).default(465),
	waterMl: z.number().int().min(500).max(10000).default(2500),
	creatineG: z.number().finite().min(0).max(20).default(5),
	caloriesKcal: z.number().int().min(800).max(8000).nullable().default(null),
	maxHr: z.number().int().min(120).max(230).nullable().default(null),
});

export const userSettingsPrivacy = z.strictObject({
	shareDiagnostics: z.boolean().default(false),
	discardMealPhotos: z.boolean().default(true),
});

export const userSettingsBody = z.strictObject({
	displayName: z.string().trim().max(60).default(""),
	units: z.enum(["metric", "imperial"]).default("metric"),
	goals: userSettingsGoals.default({
		sleepMinutes: 465,
		waterMl: 2500,
		creatineG: 5,
		caloriesKcal: null,
		maxHr: null,
	}),
	privacy: userSettingsPrivacy.default({
		shareDiagnostics: false,
		discardMealPhotos: true,
	}),
});
export type UserSettingsBody = z.infer<typeof userSettingsBody>;

export type UserSettingsState = UserSettingsBody & {
	revision: number;
	updatedAt: string | null;
};

export const measurementInput = z
	.strictObject({
		kind: z.literal("measurement"),
		id: z.uuid(),
		measuredAt: z.iso.date(),
		weightKg: z.number().finite().min(20).max(300).nullable(),
		bodyFatPct: z.number().finite().min(2).max(70).nullable(),
		waistCm: z.number().finite().min(40).max(220).nullable(),
		note: z.string().trim().max(200).default(""),
	})
	.refine(
		(m) => m.weightKg !== null || m.bodyFatPct !== null || m.waistCm !== null,
		{ message: "at_least_one_measurement" },
	);

export const settingsCommand = z.discriminatedUnion("kind", [
	z.strictObject({
		kind: z.literal("settings"),
		previous: z.number().int().min(0),
		value: userSettingsBody,
	}),
	measurementInput,
]);
export type SettingsCommand = z.infer<typeof settingsCommand>;

export type BodyMeasurement = {
	id: string;
	measuredAt: string;
	weightKg: number | null;
	bodyFatPct: number | null;
	waistCm: number | null;
	note: string;
	createdAt: string;
};

export type TokenMetadata = {
	id: string;
	scope: "apple" | "garmin";
	createdAt: string;
	expiresAt: string;
	revokedAt: string | null;
};
