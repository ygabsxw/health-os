import { z } from "zod";

const score = z.number().min(0).max(10);
export const energyObservation = z.strictObject({
	day: z.iso.date(),
	sleep: z.number().min(0).max(1440).nullable(),
	energy: score.nullable(),
});
export const measurement = z
	.strictObject({
		id: z.uuid(),
		day: z.iso.date(),
		kind: z.enum(["weight", "waist", "bodyFat", "lab"]),
		value: z.number().finite().min(0).max(1e9),
		label: z.string().trim().max(100),
		unit: z.string().trim().max(30),
		source: z.string().trim().min(1).max(100),
	})
	.refine((m) => {
		if (m.kind === "lab") return !!m.label && !!m.unit;
		if (m.kind === "weight") return m.unit === "kg" && m.value > 0;
		if (m.kind === "waist") return m.unit === "cm" && m.value > 0;
		return m.unit === "%" && m.value <= 100;
	});
export const experiment = z
	.strictObject({
		title: z.string().trim().min(1).max(120),
		a: z.string().trim().min(1).max(120),
		b: z.string().trim().min(1).max(120),
		outcome: z.string().trim().min(1).max(120),
		start: z.iso.date(),
		duration: z.int().min(1).max(14),
		washout: z.int().min(0).max(14),
		orders: z
			.array(z.enum(["AB", "BA"]))
			.min(3)
			.max(12),
		values: z.record(z.iso.date(), score),
	})
	.refine(
		(e) =>
			e.a.toLowerCase() !== e.b.toLowerCase() &&
			Object.keys(e.values).length <= 336,
	);
export const approval = z.strictObject({
	algorithm: z.literal("energia-sono-linear-v1"),
	fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
	cutoff: z.iso.date(),
	at: z.iso.date(),
	slope: z.number().finite(),
	intercept: z.number().finite(),
	minSleep: z.number().min(0).max(1440),
	maxSleep: z.number().min(0).max(1440),
	validationMae: z.number().min(0).max(10),
	baselineMae: z.number().min(0).max(10),
});
export const workspace = z
	.strictObject({
		version: z.literal(1),
		observations: z.array(energyObservation).max(180),
		measurements: z.array(measurement).max(500),
		experiment: experiment.nullable(),
		approval: approval.nullable(),
	})
	.refine(
		(value) =>
			new Set(value.observations.map((item) => item.day)).size ===
				value.observations.length &&
			new Set(value.measurements.map((item) => item.id)).size ===
				value.measurements.length,
	);
export type Workspace = z.infer<typeof workspace>;
export type Experiment = z.infer<typeof experiment>;
export type Measurement = z.infer<typeof measurement>;
export type EnergyObservation = z.infer<typeof energyObservation>;
export const emptyWorkspace: Workspace = {
	version: 1,
	observations: [],
	measurements: [],
	experiment: null,
	approval: null,
};
