import type {
	EnergyObservation,
	Experiment,
} from "../validation/calibration.ts";
import { shift } from "./contracts.ts";

const mean = (values: number[]) =>
	values.reduce((sum, value) => sum + value, 0) / values.length;
const clip = (value: number) => Math.max(0, Math.min(10, value));
export const energyVersion = "energia-sono-linear-v1";

export function predictEnergy(
	sleepMinutes: number,
	model: { slope: number; intercept: number },
) {
	return clip(model.intercept + (sleepMinutes / 60) * model.slope);
}

export function evaluateEnergy(
	observations: EnergyObservation[],
	asOf: string,
) {
	const days = observations
		.filter((item) => item.day < asOf)
		.sort((a, b) => a.day.localeCompare(b.day));
	const byDay = new Map(days.map((item) => [item.day, item]));
	const pairs = days.flatMap((item) => {
		const target = byDay.get(shift(item.day, 1));
		return item.sleep !== null && target && target.energy !== null
			? [{ day: target.day, x: item.sleep / 60, y: target.energy }]
			: [];
	});
	// Hold out the final 30 calendar days, independent of observation coverage.
	const cutoff = shift(asOf, -30);
	const fit = pairs.filter((p) => p.day < cutoff);
	const validation = pairs.filter((p) => p.day >= cutoff);
	const coverage = {
		cutoff,
		fitCount: fit.length,
		validationCount: validation.length,
	};
	if (fit.length < 20 || validation.length < 10)
		return { ...coverage, model: null };
	const centerX = mean(fit.map((p) => p.x)),
		baseline = mean(fit.map((p) => p.y));
	const variance = fit.reduce((sum, p) => sum + (p.x - centerX) ** 2, 0);
	if (variance < 1e-8) return { ...coverage, model: null };
	const covariance = fit.reduce(
		(sum, p) => sum + (p.x - centerX) * (p.y - baseline),
		0,
	);
	const slope = covariance / (variance + fit.length * 0.1);
	const intercept = baseline - slope * centerX;
	const validationMae = mean(
		validation.map((p) => Math.abs(p.y - clip(intercept + slope * p.x))),
	);
	const baselineMae = mean(validation.map((p) => Math.abs(p.y - baseline)));
	return {
		...coverage,
		model: {
			slope,
			intercept,
			validationMae,
			baselineMae,
			minSleep: Math.min(...fit.map((p) => p.x * 60)),
			maxSleep: Math.max(...fit.map((p) => p.x * 60)),
		},
		pairs,
	};
}

export function experimentDays(plan: Experiment) {
	return plan.orders.flatMap((order, pair) =>
		Array.from({ length: 2 }, (_, block) => ({
			pair,
			arm: order[block] === "A" ? ("A" as const) : ("B" as const),
			days: Array.from({ length: plan.duration }, (_, index) =>
				shift(
					plan.start,
					(pair * 2 + block) * (plan.duration + plan.washout) + index,
				),
			),
		})),
	);
}
export function evaluateExperiment(plan: Experiment, asOf: string) {
	const blocks = experimentDays(plan).map((block) => {
		const values = block.days.map((day) =>
			day < asOf ? plan.values[day] : undefined,
		);
		const complete = values.every(
			(value): value is number => value !== undefined,
		);
		return { ...block, mean: complete ? mean(values) : null };
	});
	const differences = plan.orders.flatMap((_, pair) => {
		const a = blocks.find(
			(block) => block.pair === pair && block.arm === "A",
		)?.mean;
		const b = blocks.find(
			(block) => block.pair === pair && block.arm === "B",
		)?.mean;
		return a != null && b != null ? [b - a] : [];
	});
	const n = differences.length;
	if (n < 3) return { blocks, n, estimate: null, range: null };
	const sensitivity = differences.map((_, index) =>
		mean(differences.filter((_, other) => other !== index)),
	);
	return {
		blocks,
		n,
		estimate: mean(differences),
		range: { min: Math.min(...sensitivity), max: Math.max(...sensitivity) },
	};
}
