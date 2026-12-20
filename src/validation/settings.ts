import { z } from "zod";

export const userSettingsGoals = z.strictObject({
	wakeTime: z
		.string()
		.regex(/^([01]\d|2[0-3]):[0-5]\d$/)
		.optional(),
	references: z
		.strictObject({
			edwards: z.number().min(1).max(10000),
			exponential: z.number().min(1).max(10000),
			banister: z.number().min(1).max(10000),
		})
		.optional(),
	strainTarget: z.number().min(0).max(21).optional(),
	zones: z
		.tuple([z.number(), z.number(), z.number(), z.number(), z.number()])
		.refine((a) => a.every((n, i) => n <= 100 && n > (a[i - 1] ?? 0)))
		.optional(),
	protein: z.number().min(1).max(1000).optional(),
	carbs: z.number().min(1).max(2000).optional(),
	fat: z.number().min(1).max(1000).optional(),
	sleepMinutes: z.number().int().min(300).max(720).default(465),
	waterMl: z.number().int().min(500).max(10000).default(2500),
	creatineG: z.number().finite().min(0).max(20).default(5),
	caloriesKcal: z.number().int().min(800).max(8000).nullable().default(null),
	maxHr: z.number().int().min(120).max(230).nullable().default(null),
	banister: z.enum(["first", "second"]).nullable().optional(),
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
		extra: z
			.array(
				z.strictObject({
					name: z
						.string()
						.trim()
						.min(1)
						.max(36)
						.regex(/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u),
					cm: z.number().positive().max(300),
				}),
			)
			.max(16)
			.refine(
				(xs) => new Set(xs.map((x) => x.name.toLowerCase())).size === xs.length,
			)
			.optional(),
		waistCm: z.number().finite().min(40).max(220).nullable(),
		note: z.string().trim().max(200).default(""),
	})
	.refine(
		(m) =>
			m.weightKg !== null ||
			m.bodyFatPct !== null ||
			m.waistCm !== null ||
			!!m.extra?.length,
		{ message: "at_least_one_measurement" },
	);

export const settingsCommand = z.discriminatedUnion("kind", [
	z.strictObject({
		kind: z.literal("settings"),
		previous: z.number().int().min(0),
		value: userSettingsBody,
	}),
	measurementInput,
	z.strictObject({
		kind: z.literal("delete_measurement"),
		id: z.uuid(),
	}),
]);
export type SettingsCommand = z.infer<typeof settingsCommand>;

export type BodyMeasurement = {
	id: string;
	measuredAt: string;
	weightKg: number | null;
	bodyFatPct: number | null;
	extra?: { name: string; cm: number }[];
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
