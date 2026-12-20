import type { MuscleSettings } from "../validation/training.ts";
import type { Workout } from "../validation/workouts.ts";
import { muscles } from "./training.ts";

export type Region = keyof typeof muscles;
export const groups = Object.keys(muscles) as Region[];
export const hour = 3600000;
export const day = hour * 24;
export const defaultMuscle: MuscleSettings = {
	model: "exponential",
	groups: {},
};
export function groupConfig(key: Region, settings = defaultMuscle) {
	return settings.groups[key] ?? { name: muscles[key], halfLife: 24, q: 10 };
}

type Stimulus = {
	id: string;
	at: number;
	exercise: string;
	region: Region;
	direct: boolean;
	sets: number;
	weighted: number;
	kg: number;
	reps: number;
	volume: number;
	ratio: number | null;
	side?: string;
	rir?: number;
};
export const RIR_WEIGHTS = [1.5, 1.3, 1.1, 1] as const;
export function muscleEvents(
	items: Workout[],
	asOf: number,
	options?: { includeJiu?: boolean },
) {
	const events: Stimulus[] = [];
	const sessions = [...new Map(items.map((w) => [w.id, w])).values()]
		.map((w) => ({
			w,
			start: Date.parse(w.startedAt),
			end: Date.parse(w.startedAt) + w.minutes * 60000,
		}))
		.filter(({ end }) => end <= asOf)
		.sort((a, b) => a.start - b.start);
	const references = new Map<string, number>();
	const pending: { end: number; volumes: Map<string, number> }[] = [];
	for (const { w, start, end } of sessions) {
		if (w.kind === "jiu") {
			if (options?.includeJiu && w.regions?.length) {
				const effort = w.rpe !== undefined ? Math.max(0.4, w.rpe / 7) : 0.7;
				const sets = Math.min(4, Math.max(0.5, (w.minutes / 60) * 1.5));
				for (const region of new Set(w.regions)) {
					events.push({
						id: w.id,
						at: end,
						exercise: `Jiu-Jitsu (${w.gear === "gi" ? "Gi" : "No-Gi"})`,
						region,
						direct: false,
						sets,
						weighted: sets * effort,
						volume: 0,
						ratio: null,
						kg: 0,
						reps: 0,
						rir: undefined,
					});
				}
			}
			continue;
		}
		if (w.kind !== "strength") continue;
		for (let i = pending.length - 1; i >= 0; i--) {
			const earlier = pending[i];
			if (!earlier || earlier.end > start) continue;
			for (const [key, volume] of earlier.volumes)
				references.set(key, Math.max(references.get(key) ?? 0, volume));
			pending.splice(i, 1);
		}
		const volumes = new Map<string, number>();
		for (const s of w.sets) {
			if (s.warmup) continue;
			const key = s.exercise.normalize("NFC").toLocaleLowerCase("pt-BR");
			const volume = s.kg * s.reps;
			volumes.set(key, (volumes.get(key) ?? 0) + volume);
			const ref = references.get(key);
			const weight = s.rir === undefined ? 1 : (RIR_WEIGHTS[s.rir] ?? 0.7);
			for (const [region, sets, direct] of [
				[s.muscle, s.coefficient ?? 1, true],
				[
					s.secondary === s.muscle ? undefined : s.secondary,
					s.secondaryCoefficient ?? 0.5,
					false,
				],
			] as const) {
				if (!region || !sets) continue;
				events.push({
					id: w.id,
					at: end,
					exercise: s.exercise,
					region,
					direct,
					sets,
					weighted: weight * sets,
					volume: volume * sets,
					ratio: ref ? (volume * sets) / ref : null,
					side: s.side,
					kg: s.kg,
					reps: s.reps,
					rir: s.rir,
				});
			}
		}
		pending.push({ end, volumes });
	}
	return events.sort((a, b) => b.at - a.at);
}

// Absolute instants keep residuals continuous through midnight and DST changes.
export function readiness(
	events: Stimulus[],
	at: number,
	config: { halfLife: number; q: number },
) {
	let residual = 0,
		linear = 0,
		last = 0;
	for (const e of events) {
		const elapsed = (at - e.at) / hour;
		if (elapsed < 0) continue;
		last = Math.max(last, e.at);
		residual += e.weighted * 2 ** (-elapsed / config.halfLife);
		linear += e.weighted * Math.max(0, 1 - elapsed / 48);
	}
	const score = (v: number) => 100 * Math.exp(-v / config.q);
	return {
		last,
		residual,
		linearResidual: linear,
		exponential: last ? score(residual) : null,
		linear: last ? score(linear) : null,
	};
}
export function distribution(events: Stimulus[]) {
	let direct = 0,
		indirect = 0,
		weighted = 0,
		volume = 0,
		rir = 0,
		ratio = 0,
		refs = 0;
	for (const e of events) {
		if (e.direct) direct += e.sets;
		else indirect += e.sets;
		weighted += e.weighted;
		volume += e.volume;
		if (e.rir !== undefined) rir++;
		if (e.ratio !== null) {
			ratio += e.ratio;
			refs++;
		}
	}
	return {
		direct,
		indirect,
		sets: direct + indirect,
		volume,
		weighted,
		rir,
		ratio: refs ? ratio : null,
		refs,
		count: events.length,
	};
}
export function muscleRows(
	items: Workout[],
	asOf: number,
	settings = defaultMuscle,
) {
	const all = muscleEvents(items, asOf);
	return groups
		.map((key) => {
			const config = groupConfig(key, settings);
			const events = all.filter((e) => e.region === key);
			const week = distribution(events.filter((e) => e.at > asOf - 7 * day));
			const recent = distribution(events.filter((e) => e.at > asOf - 42 * day));
			const state = readiness(events, asOf, config);
			return {
				key,
				name: config.name,
				config,
				events,
				week,
				recent,
				state,
				score: recent.count ? state[settings.model] : null,
			};
		})
		.sort((a, b) => (a.score ?? 101) - (b.score ?? 101));
}
export function muscleSummary(
	items: Workout[],
	asOf: number,
	settings = defaultMuscle,
) {
	return muscleRows(items, asOf, settings).flatMap((r) =>
		r.score === null
			? []
			: [
					{
						name: r.name,
						readiness: Math.round(r.score),
						sets: r.week.sets,
						last: r.state.last,
					},
				],
	);
}
