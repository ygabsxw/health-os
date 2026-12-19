import { clip } from "./contracts.ts";

export const energyModel = {
	version: "1.0.0",
	minutes: 15,
	maxGapMinutes: 10,
	sleep: 8,
	rest: 2,
	routine: -1.5,
	activityMin: 3,
	activityMax: 10,
	lowStress: 25,
	restingMargin: 10,
} as const;
export type EnergySource = "health" | "garmin";
export type EnergyEvent = {
	start: number;
	end: number;
	source: string;
	kind: "sleep" | "nap" | "activity" | "sensor";
	bpm?: number;
	rpe?: number;
	stress?: number;
	efficiency?: number;
};
export type Reading = { at: number; value: number; id?: string };
export type EnergyInput = {
	start: number;
	end: number;
	asOf: number;
	battery: Reading[];
	charged: number | null;
	drained: number | null;
	recovery: Reading | null;
	events: EnergyEvent[];
	resting: number | null;
	maxHr: number | null;
	checkins: Reading[];
};
export type EnergyPoint = {
	at: string;
	from: string;
	value: number;
	gap: boolean;
	source: string;
	state:
		| "sleep"
		| "nap"
		| "activity"
		| "rest"
		| "routine"
		| "seed"
		| "external";
	bpm?: number;
	rpe?: number;
	stress?: number;
	efficiency?: number;
	delta: number | null;
};
export type EnergyCurve = {
	current: number | null;
	charged: number | null;
	drained: number | null;
	coverage: number;
	points: EnergyPoint[];
	peak: EnergyPoint | null;
	low: EnergyPoint | null;
};
export type EnergyReport = {
	day: string;
	today: string;
	asOf: string;
	start: string;
	end: string;
	timezone: string;
	primary: EnergySource;
	preference: EnergySource;
	seed: "garmin" | "recovery" | null;
	health: EnergyCurve;
	garmin: EnergyCurve;
	checkins: Reading[];
	history: { day: string; health: number | null; garmin: number | null }[];
	writable: boolean;
	maxHr: number | null;
	resting: number | null;
};
const iso = (at: number) => new Date(at).toISOString();
const hour = 3600000;
const step = energyModel.minutes * 60000;
const precise = (n: number) => Math.round(n * 1000) / 1000;

function curve(
	points: EnergyPoint[],
	charged: number | null,
	drained: number | null,
	coverage: number,
): EnergyCurve {
	let peak: EnergyPoint | null = null,
		low: EnergyPoint | null = null;
	for (const p of points) {
		if (!peak || p.value > peak.value) peak = p;
		if (!low || p.value < low.value) low = p;
	}
	return {
		points,
		current: points.at(-1)?.value ?? null,
		charged,
		drained,
		coverage: clip(coverage, 0, 1),
		peak,
		low,
	};
}

// Convert contiguous, observed signal spans into 15 minute windows. One reading alone
// never justifies a window. No extrapolation beyond the latest reading.
export function signalSpans(
	readings: Reading[],
	source: string,
	key: "stress" | "bpm",
	start: number,
) {
	const sorted = [...readings].sort((a, b) => a.at - b.at);
	const spans: EnergyEvent[] = [];
	let weight = 0;
	for (let i = 1; i < sorted.length; i++) {
		const a = sorted[i - 1],
			b = sorted[i];
		if (
			!a ||
			!b ||
			b.at <= a.at ||
			b.at - a.at > energyModel.maxGapMinutes * 60000
		)
			continue;
		let t = a.at;
		while (t < b.at) {
			const boundary = start + (Math.floor((t - start) / step) + 1) * step;
			const end = Math.min(b.at, boundary);
			const value = (a.value + b.value) / 2;
			const prev = spans.at(-1);
			if (prev && prev.end === t && t % step !== start % step) {
				weight += value * (end - t);
				prev.end = end;
				prev[key] = Math.round(weight / (end - prev.start));
			} else {
				weight = value * (end - t);
				spans.push({
					start: t,
					end,
					source,
					kind: "sensor",
					[key]: Math.round(value),
				});
			}
			t = end;
		}
	}
	return spans;
}

function classify(active: EnergyEvent[], input: EnergyInput) {
	const exercise = active.find((e) => e.kind === "activity");
	const sleep = active.find((e) => e.kind === "nap" || e.kind === "sleep");
	if (!exercise && sleep) {
		const efficiency = sleep.efficiency ?? 1;
		return {
			state: sleep.kind === "nap" ? ("nap" as const) : ("sleep" as const),
			source: sleep.source,
			efficiency,
			rate: energyModel.sleep * efficiency,
		};
	}
	const heart = active.find((e) => e.bpm !== undefined);
	const stressSignal = active.find((e) => e.stress !== undefined);
	const bpm = heart?.bpm;
	const stress = stressSignal?.stress;
	const rpe = active.find((e) => e.rpe !== undefined)?.rpe;
	const source = [
		...new Set(
			[
				exercise?.source,
				heart?.source,
				exercise ? null : stressSignal?.source,
			].filter(Boolean),
		),
	].join(" + ");
	if (exercise) {
		const relative =
			bpm && input.maxHr ? clip((bpm / input.maxHr - 0.5) / 0.5, 0, 1) : null;
		const intensity =
			rpe !== undefined && heart?.kind !== "activity"
				? rpe / 10
				: (relative ?? (rpe !== undefined ? rpe / 10 : 0));
		return {
			state: "activity" as const,
			source,
			bpm,
			rpe,
			rate:
				-energyModel.activityMin -
				(energyModel.activityMax - energyModel.activityMin) * intensity,
		};
	}
	const calm =
		bpm !== undefined &&
		input.resting !== null &&
		bpm <= input.resting + energyModel.restingMargin;
	const rest =
		stress !== undefined &&
		stress <= energyModel.lowStress &&
		(bpm === undefined || calm);
	const rate = rest
		? energyModel.rest * (1 - stress / 100)
		: energyModel.routine * (1 + (stress ?? 0) / 100);
	return {
		state: rest ? ("rest" as const) : ("routine" as const),
		source,
		bpm,
		stress,
		rate,
	};
}

// Reconstruct the day from its first real seed. Granularity is reduced at event
// boundaries, so short sessions and overlap never consume a full extra interval.
export function energyDay(input: EnergyInput) {
	const { start, end, asOf } = input;
	const stop = Math.min(asOf, end);
	const visible = ({ at, value }: Reading) =>
		at >= start && at < end && at <= stop && value >= 0 && value <= 100;
	const span = Math.max(1, stop - start);
	const levels = [
		...new Map(input.battery.filter(visible).map((r) => [r.at, r])).values(),
	].sort((a, b) => a.at - b.at);
	let observed = 0;
	const original: EnergyPoint[] = levels.map((r, i) => {
		const prev = levels[i - 1];
		const gap = !prev || r.at - prev.at > step;
		if (!gap) observed += r.at - prev.at;
		return {
			at: iso(r.at),
			from: iso(gap ? r.at : prev.at),
			value: r.value,
			gap,
			state: "external",
			source: "Garmin Body Battery",
			delta: gap ? null : precise(r.value - prev.value),
		};
	});
	const garmin = curve(original, input.charged, input.drained, observed / span);
	const seed =
		levels[0] ??
		(input.recovery && visible(input.recovery) ? input.recovery : null);
	const points: EnergyPoint[] = [];
	if (!seed)
		return { garmin, health: curve(points, null, null, 0), seed: null };
	let value = seed.value,
		last = seed.at,
		charged = 0,
		drained = 0,
		covered = 0;
	points.push({
		at: iso(last),
		from: iso(last),
		value: precise(value),
		gap: true,
		source: levels.length ? "Garmin Body Battery" : "Recovery A",
		state: "seed",
		delta: null,
	});
	const events = input.events.filter(
		(e) =>
			e.start < stop && e.end > seed.at && e.end <= asOf && e.start < e.end,
	);
	for (let boundary = start; boundary < stop; boundary += step) {
		const a = Math.max(seed.at, boundary),
			b = Math.min(stop, boundary + step);
		if (b <= a) continue;
		const touched = events.filter((e) => e.end > a && e.start < b);
		if (!touched.length) continue;
		const cuts = [
			...new Set([
				a,
				b,
				...touched.flatMap((e) => [Math.max(a, e.start), Math.min(b, e.end)]),
			]),
		].sort((x, y) => x - y);
		for (const [i, t] of cuts.entries()) {
			const next = cuts[i + 1];
			if (next === undefined) continue;
			const active = touched.filter((e) => e.start <= t && e.end >= next);
			if (!active.length) continue;
			const { rate, ...context } = classify(active, input);
			const updated = clip(value + (rate * (next - t)) / hour, 0, 100);
			const delta = updated - value;
			covered += next - t;
			charged += Math.max(0, delta);
			drained += Math.max(0, -delta);
			points.push({
				at: iso(Math.min(end - 1, next)),
				from: iso(t),
				gap: t > last,
				value: precise(updated),
				delta: precise(delta),
				...context,
			});
			value = updated;
			last = next;
		}
	}
	return {
		garmin,
		health: curve(
			points,
			covered ? precise(charged) : null,
			covered ? precise(drained) : null,
			covered / span,
		),
		seed: levels.length ? ("garmin" as const) : ("recovery" as const),
	};
}
