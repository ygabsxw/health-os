import type { ReportDay } from "../validation/insights.ts";
import { shift } from "./contracts.ts";

export const reportMetrics = {
	strain: { name: "Strain médio", unit: "/ 21" },
	volumeKg: { name: "Volume de musculação", unit: "kg × rep." },
	workingSets: { name: "Séries sem aquecimento", unit: "séries" },
	battery: { name: "Bateria Health OS · último cálculo diário", unit: "%" },
	weightKg: { name: "Peso", unit: "kg" },
	waistCm: { name: "Cintura", unit: "cm" },
	bodyFatPct: { name: "Gordura corporal", unit: "%" },
	sleepMinutes: { name: "Sono médio", unit: "min" },
	energy: { name: "Energia média", unit: "/ 10" },
	fatigue: { name: "Fadiga média", unit: "/ 10" },
	recovery: { name: "Recovery médio", unit: "pts" },
	workouts: { name: "Treinos por dia com registro", unit: "sessões" },
	srpe: { name: "Carga percebida média", unit: "UA" },
	calories: { name: "Calorias registradas por dia", unit: "kcal" },
	waterMl: { name: "Água registrada por dia", unit: "mL" },
	creatineG: { name: "Creatina registrada por dia", unit: "g" },
} as const;
export type Metric = keyof typeof reportMetrics;
export function average(days: ReportDay[], key: Metric) {
	const known = days.flatMap((day) => (day[key] == null ? [] : [day[key]]));
	return {
		value: known.length
			? known.reduce((sum, n) => sum + n, 0) / known.length
			: null,
		n: known.length,
		days: days.length,
	};
}

type Pair = { day: string; x: number; y: number };
function ranks(values: number[]) {
	const sorted = values
		.map((value, index) => ({ value, index }))
		.sort((a, b) => a.value - b.value);
	const result = Array<number>(values.length);
	for (let first = 0; first < sorted.length; ) {
		let last = first + 1;
		while (last < sorted.length && sorted[last]?.value === sorted[first]?.value)
			last++;
		for (const sample of sorted.slice(first, last))
			result[sample.index] = (first + last - 1) / 2;
		first = last;
	}
	return result;
}
function spearman(pairs: Pair[]) {
	if (pairs.length < 6) return null;
	const a = ranks(pairs.map((p) => p.x)),
		b = ranks(pairs.map((p) => p.y));
	const center = (pairs.length - 1) / 2;
	let ab = 0,
		aa = 0,
		bb = 0;
	for (const [index, value] of a.entries()) {
		const x = value - center,
			y = (b[index] ?? center) - center;
		aa += x * x;
		bb += y * y;
		ab += x * y;
	}
	return aa && bb ? ab / Math.sqrt(aa * bb) : null;
}
export function association(
	days: ReportDay[],
	x: Metric,
	y: Metric,
	lag: 0 | 1,
) {
	const byDate = new Map(days.map((day) => [day.day, day]));
	const pairs = days.flatMap((day) => {
		const a = day[x],
			b = byDate.get(shift(day.day, lag))?.[y];
		return a != null && b != null ? [{ day: day.day, x: a, y: b }] : [];
	});
	const n = pairs.length;
	const value = n >= 10 ? spearman(pairs) : null;
	if (value === null) return { n, value, range: null };
	// Sensitivity to removing three consecutive calendar days. This is not a confidence interval.
	const variants = pairs.flatMap(({ day }) => {
		const end = shift(day, 2);
		const estimate = spearman(
			pairs.filter((pair) => pair.day < day || pair.day > end),
		);
		return estimate === null ? [] : [estimate];
	});
	return {
		n,
		value,
		range: variants.length
			? { min: Math.min(value, ...variants), max: Math.max(value, ...variants) }
			: null,
	};
}
