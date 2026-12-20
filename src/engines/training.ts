import type { z } from "zod";
import type { MuscleSettings } from "../validation/training.ts";
import type { muscle, Workout } from "../validation/workouts.ts";

export const muscles: Record<z.infer<typeof muscle>, string> = {
	chest: "Peitoral",
	shoulders: "Ombros",
	arms: "Braços",
	abs: "Abdômen",
	quads: "Quadríceps",
	back: "Costas",
	glutes: "Glúteos",
	hamstrings: "Posteriores de coxa",
	calves: "Panturrilhas",
	frontDelts: "Deltoide anterior",
	sideDelts: "Deltoide lateral",
	rearDelts: "Deltoide posterior",
	triceps: "Tríceps",
	biceps: "Bíceps",
	forearms: "Antebraços e pegada",
	lats: "Dorsais",
	traps: "Trapézio",
	lumbar: "Lombar",
	adductors: "Adutores",
	abductors: "Abdutores",
};
export const anterior = ["chest", "shoulders", "arms", "abs", "quads"] as const;
export const posterior = ["back", "glutes", "hamstrings", "calves"] as const;
export function trainingSummary(
	sessions: Workout[],
	asOf: number,
	muscleSettings?: MuscleSettings,
) {
	const loads = {
		strength: { count: 0, srpe: 0, rated: 0 },
		gi: { count: 0, srpe: 0, rated: 0 },
		nogi: { count: 0, srpe: 0, rated: 0 },
	};
	const records = new Map<
		string,
		{
			exercise: string;
			kg: number;
			one: number | null;
			estimate: number | null;
		}
	>();
	const regions = new Map<
		keyof typeof muscles,
		{
			sets: number;
			residual: number;
			linear: number;
			jiu: number;
			unweighted: boolean;
		}
	>();
	function region(key: keyof typeof muscles) {
		const entry = regions.get(key) ?? {
			sets: 0,
			residual: 0,
			linear: 0,
			jiu: 0,
			unweighted: false,
		};
		regions.set(key, entry);
		return entry;
	}
	for (const session of sessions) {
		const hours =
			(asOf - Date.parse(session.startedAt) - session.minutes * 60000) /
			3600000;
		if (hours < 0) continue;
		if (hours <= 168) {
			const load =
				loads[session.kind === "strength" ? "strength" : session.gear];
			load.count++;
			if (session.rpe !== undefined) {
				load.rated++;
				load.srpe += session.minutes * session.rpe;
			}
		}
		if (session.kind === "jiu") {
			if (hours <= 168)
				for (const key of new Set(session.regions)) region(key).jiu++;
			continue;
		}
		for (const set of session.sets) {
			if (set.warmup) continue;
			if (set.kg > 0) {
				const key = exerciseKey(set.exercise);
				const current = records.get(key) ?? {
					exercise: set.exercise,
					kg: 0,
					one: null,
					estimate: null,
				};
				current.kg = Math.max(current.kg, set.kg);
				if (set.reps === 1) current.one = Math.max(current.one ?? 0, set.kg);
				if (set.reps >= 2 && set.reps <= 10)
					current.estimate = Math.max(
						current.estimate ?? 0,
						set.kg * (1 + set.reps / 30),
					);
				records.set(key, current);
			}
			if (hours > 168) continue;
			const weight =
				set.rir === undefined ? 1 : ([1.5, 1.3, 1.1, 1][set.rir] ?? 0.7);
			const roles = [
				[set.muscle, set.coefficient ?? 1],
				[
					set.secondary === set.muscle ? undefined : set.secondary,
					set.secondaryCoefficient ?? 0.5,
				],
			] as const;
			for (const [key, coefficient] of roles) {
				if (!key) continue;
				const value = region(key);
				const halfLife = muscleSettings?.groups[key]?.halfLife ?? 24;
				value.sets += coefficient;
				value.residual += coefficient * weight * 2 ** (-hours / halfLife);
				value.linear += coefficient * weight * Math.max(0, 1 - hours / 48);
				value.unweighted ||= set.rir === undefined;
			}
		}
	}
	return {
		records: [...records.values()].sort((a, b) =>
			a.exercise.localeCompare(b.exercise, "pt-BR"),
		),
		regions,
		loads,
	};
}

const exerciseKey = (name: string) =>
	name.normalize("NFC").toLocaleLowerCase("pt-BR");

function exerciseVolumes(session: Extract<Workout, { kind: "strength" }>) {
	const values = new Map<string, { exercise: string; volume: number }>();
	for (const set of session.sets) {
		if (set.warmup) continue;
		const key = exerciseKey(set.exercise);
		const entry = values.get(key) ?? { exercise: set.exercise, volume: 0 };
		entry.volume += set.kg * set.reps;
		values.set(key, entry);
	}
	return values;
}

export function relativeVolumes(
	session: Extract<Workout, { kind: "strength" }>,
	history: Workout[],
) {
	const latest = Date.parse(session.startedAt);
	const maxima = new Map<string, number>();
	for (const previous of history) {
		if (previous.kind !== "strength" || previous.id === session.id) continue;
		if (Date.parse(previous.startedAt) + previous.minutes * 60000 > latest)
			continue;
		for (const [key, entry] of exerciseVolumes(previous)) {
			maxima.set(key, Math.max(maxima.get(key) ?? 0, entry.volume));
		}
	}
	return [...exerciseVolumes(session)].map(([key, { exercise, volume }]) => {
		const reference = maxima.get(key);
		return { exercise, volume, ratio: reference ? volume / reference : null };
	});
}

export function roundStats(
	workout: Extract<Workout, { kind: "jiu" }>,
	session: import("./contracts.ts").Session,
) {
	let start = workout.roundOffset ?? 0;
	const samples = session.samples.flatMap((s) =>
		s.artifact || s.bpm === null ? [] : [{ second: s.second, bpm: s.bpm }],
	);
	return workout.rounds.map((round) => {
		const end = start + round.seconds;
		const points = samples.filter((s) => s.second >= start && s.second <= end);
		const complete =
			(points[0]?.second ?? Infinity) - start <= 5 &&
			end - (points.at(-1)?.second ?? -Infinity) <= 5 &&
			points.every(
				(s, i) => !i || s.second - (points[i - 1]?.second ?? 0) <= 30,
			);
		const recovery = samples.find(
			(s) =>
				s.second >= end + 60 && s.second <= end + Math.min(65, round.rest ?? 0),
		);
		const final = points.at(-1);
		const result = {
			start,
			end,
			rest: round.rest,
			average: complete
				? Math.round(points.reduce((sum, s) => sum + s.bpm, 0) / points.length)
				: null,
			peak: complete ? Math.max(...points.map((s) => s.bpm)) : null,
			hrr: complete && final && recovery ? final.bpm - recovery.bpm : null,
		};
		start = end + (round.rest ?? 0);
		return result;
	});
}
