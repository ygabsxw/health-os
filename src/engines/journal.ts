import type {
	Change,
	Habit,
	JournalData,
	Value,
} from "../validation/journal.ts";
import { shift } from "./contracts.ts";

export const targets = {
	energy: ["Energia percebida", "/10"],
	fatigue: ["Fadiga", "/10"],
	sleepQuality: ["Qualidade percebida", "/10"],
	performance: ["Desempenho", "/10"],
	sleep: ["Sono", " min"],
	hrv: ["HRV Garmin", " ms"],
	rhr: ["FC de repouso Garmin", " bpm"],
	recovery: ["Recovery", "/100"],
};
export type Target = keyof typeof targets;
export function displayAnswer(h: Habit, v: Value) {
	if (typeof v === "boolean") return v ? "Sim" : "Não";
	if (h.type === "count") return "1 vez";
	return (
		String(v) +
		(h.type === "scale"
			? "/10"
			: h.type === "duration"
				? " min"
				: h.unit
					? ` ${h.unit}`
					: "")
	);
}
export function answers(entries: Change[], id: string) {
	return entries
		.flatMap((e) =>
			e.body.kind === "event" && e.body.habit === id
				? [{ day: e.day, time: e.time, value: e.body.value, entry: e }]
				: [],
		)
		.sort((a, b) => b.day.localeCompare(a.day) || b.time.localeCompare(a.time));
}
function summary(items: { day: string; value: number }[]) {
	const n = items.length;
	const mean = n ? items.reduce((s, i) => s + i.value, 0) / n : null;
	const sd =
		mean !== null && n > 1
			? Math.sqrt(
					items.reduce((s, i) => s + (i.value - mean) ** 2, 0) / (n - 1),
				)
			: null;
	return { items, n, mean, sd };
}
type Filters = {
	from: string;
	to: string;
	weekday: string;
	modality: string;
	lag: number;
	target: Target;
	threshold: string;
};
export function impact(
	data: JournalData,
	habit: Habit,
	{ from, to, weekday, modality, lag, target, threshold }: Filters,
) {
	const events = answers(data.entries, habit.id).filter(
		(e) =>
			e.day >= from &&
			e.day <= to &&
			(!weekday || new Date(e.day).getUTCDay() === Number(weekday)) &&
			(!modality ||
				data.links.some((i) => i.day === e.day && i.modality === modality)),
	);
	const groups: [
		{ day: string; value: number }[],
		{ day: string; value: number }[],
	] = [[], []];
	for (const [day, rows] of Map.groupBy(events, (r) => r.day)) {
		const next = shift(day, lag);
		if (next > to) continue;
		let result: number | null | undefined;
		if (
			target === "hrv" ||
			target === "rhr" ||
			target === "recovery" ||
			target === "sleep"
		)
			result = data.outcomes[next]?.[target];
		else {
			const checks = data.entries.flatMap((e) =>
				e.day === next &&
				e.body.kind === "checkin" &&
				e.body[target] !== undefined
					? [{ time: e.time, value: e.body[target] }]
					: [],
			);
			if (target === "energy" || target === "fatigue")
				for (const l of data.links)
					if (l.day === next && l[target] !== undefined)
						checks.push({ time: l.time ?? "", value: l[target] });
			result = checks.sort((a, b) => b.time.localeCompare(a.time))[0]?.value;
		}
		if (result == null) continue;
		let high: boolean;
		const last = rows[0]?.value;
		switch (habit.type) {
			case "boolean":
				high = last === true;
				break;
			case "scale":
				high = Number(last) >= Number(threshold);
				break;
			case "time":
				high = String(last) >= threshold;
				break;
			case "category":
			case "text":
				high = last === threshold;
				break;
			default:
				high =
					rows.reduce((s, e) => s + Number(e.value), 0) >= Number(threshold);
		}
		groups[high ? 0 : 1].push({ day, value: result });
	}
	const a = summary(groups[0]),
		b = summary(groups[1]);
	return {
		events,
		a,
		b,
		delta: a.mean === null || b.mean === null ? null : a.mean - b.mean,
		limited: Math.min(a.n, b.n) < 5,
	};
}
