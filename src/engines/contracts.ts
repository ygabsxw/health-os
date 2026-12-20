import { z } from "zod";

export const version = "3.0.0";
export const choices = {
	recovery: ["A", "B", "C"],
	load: ["edwards", "exponential", "banister"],
	sleep: ["fixed", "dynamic"],
} as const;
export const selectionSchema = z.strictObject({
	recovery: z.enum(choices.recovery),
	load: z.enum(choices.load),
	sleep: z.enum(choices.sleep),
});
export type Selection = z.infer<typeof selectionSchema>;
export const initial: Selection = {
	recovery: "B",
	load: "edwards",
	sleep: "fixed",
};
export const rules = {
	baselineDays: 30,
	minDays: 14,
	floors: { logHrv: 0.05, rhr: 2, temperature: 0.2, respiration: 1 },
	madScale: 1.4826,
	zLimit: 3,
	minSignals: 0.7,
	offset: 0.62,
	slope: 1.2,
	weights: {
		A: { hrv: 0.5, rhr: 0.25, sleep: 0.15, other: 0.1, check: 0 },
		B: { hrv: 0.35, rhr: 0.2, sleep: 0.25, other: 0.05, check: 0.15 },
		C: { hrv: 0.6, rhr: 0.4, sleep: 0, other: 0, check: 0 },
	},
	sleepScaleMin: 60,
	checkScale: 4,
	debtDays: 5,
	debtFactor: 0.4,
	debtCap: 60,
	strainFactor: 4,
	strainCap: 45,
	zoneWeights: { edwards: [1, 2, 3, 4, 5], exponential: [1, 2, 4, 8, 16] },
	coefficients: { first: { a: 0.64, b: 1.92 }, second: { a: 0.86, b: 1.67 } },
} as const;
const bpm = z.number().positive().max(300);
const minutes = z.number().nonnegative().max(1440);
const ref = z.number().min(0.01).max(100000).nullable();
const pct = z.number().positive().max(100);
export const settingsSchema = z
	.strictObject({
		base: z.int().min(1).max(1440),
		minimum: z.int().min(1).max(1440),
		maximum: z.int().min(1).max(1440),
		maxHr: bpm.nullable(),
		restHr: bpm.nullable(),
		banister: z.enum(["first", "second"]).nullable(),
		zones: z
			.tuple([pct, pct, pct, pct, pct])
			.refine((v) => v.every((n, i) => n > (v[i - 1] ?? 0))),
		gapSeconds: z.int().min(1).max(120),
		minCoverage: z.number().min(0.5).max(1),
		references: z.strictObject({
			edwards: ref,
			exponential: ref,
			banister: ref,
		}),
	})
	.refine(
		(v) =>
			v.minimum <= v.base &&
			v.base <= v.maximum &&
			(v.restHr === null || v.maxHr === null || v.restHr < v.maxHr),
	);
export type Settings = z.infer<typeof settingsSchema>;
export const defaults: Settings = {
	base: 465,
	minimum: 360,
	maximum: 600,
	maxHr: null,
	restHr: null,
	banister: null,
	zones: [50, 60, 70, 80, 90],
	gapSeconds: 30,
	minCoverage: 0.8,
	references: { edwards: null, exponential: null, banister: null },
};
const rating = z.number().min(0).max(10);
const session = z
	.strictObject({
		durationSeconds: z.number().positive().max(86400),
		activityId: z.string().max(32).optional(),
		averageBpm: bpm.optional(),
		rpe: rating.optional(),
		samples: z
			.array(
				z.strictObject({
					second: z.number().min(0).max(86400),
					bpm: bpm.nullable(),
					artifact: z.boolean().optional(),
				}),
			)
			.max(86401),
	})
	.refine(
		(s) =>
			(s.averageBpm === undefined || s.samples.length === 0) &&
			s.samples.every(
				({ second }, i) =>
					second <= s.durationSeconds &&
					second > (s.samples[i - 1]?.second ?? -1),
			),
	);
export type Session = z.infer<typeof session>;
export const daySchema = z
	.strictObject({
		day: z.iso.date(),
		rmssdMs: z.number().positive().max(5000).optional(),
		rhr: bpm.optional(),
		temperature: z.number().min(-50).max(60).optional(),
		respiration: z.number().positive().max(150).optional(),
		energy: rating.optional(),
		fatigue: rating.optional(),
		sleep: minutes.optional(),
		start: z.iso.datetime({ offset: true }).optional(),
		wake: z.iso.datetime({ offset: true }).optional(),
		freeDay: z.boolean().optional(),
		inBed: minutes.optional(),
		waso: minutes.optional(),
		awake: minutes.optional(),
		deep: minutes.optional(),
		light: minutes.optional(),
		rem: minutes.optional(),
		// The nap and strain belong to the waking period BEFORE this night.
		nap: minutes.optional(),
		priorStrain: z.number().min(0).max(21).optional(),
		sessions: z.array(session).min(1).max(50).optional(),
		restDay: z.boolean().optional(),
	})
	.refine(
		(d) =>
			((d.start === undefined && d.wake === undefined) ||
				(d.start !== undefined &&
					d.wake !== undefined &&
					Date.parse(d.start) < Date.parse(d.wake) &&
					Date.parse(d.wake) - Date.parse(d.start) <= 86400000)) &&
			!(d.sessions && d.restDay) &&
			!(d.inBed != null && d.sleep != null && d.sleep > d.inBed),
	);
export type Day = z.infer<typeof daySchema>;
export type Report = {
	value: number | null;
	unit: string;
	coverage: number;
	confidence: "indisponível" | "provisória" | "suficiente";
	reasons: string[];
	version: string;
};
export function report(
	value: number | null,
	unit: string,
	coverage: number,
	reasons: string[] = [],
): Report {
	return {
		value,
		unit,
		coverage,
		reasons,
		version,
		confidence:
			value === null
				? "indisponível"
				: coverage < 1 || reasons.length
					? "provisória"
					: "suficiente",
	};
}
export function shift(day: string, n: number) {
	return new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
}
const dayFormatters = new Map<string, Intl.DateTimeFormat>();
export function localDay(instant: Date, timezone: string) {
	let formatter = dayFormatters.get(timezone);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone });
		dayFormatters.set(timezone, formatter);
	}
	return formatter.format(instant);
}
export const clip = (x: number, min: number, max: number) =>
	Math.min(max, Math.max(min, x));

// Find the last instant of a civil day in the profile timezone, including DST.
export function dayEnd(date: string, timezone: string) {
	let a = Date.parse(date) - 86400000,
		b = a + 3 * 86400000;
	while (b - a > 1) {
		const mid = Math.floor((a + b) / 2);
		if (localDay(new Date(mid), timezone) <= date) a = mid;
		else b = mid;
	}
	return a;
}
