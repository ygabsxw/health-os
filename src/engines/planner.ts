import type { SleepEdit } from "../db/sleep.ts";
import { clip, type Day, rules, shift } from "./contracts.ts";
import type { Daily } from "./overview.ts";

export function sleepSignals(day: string, edits: Map<string, SleepEdit>) {
	const result: Partial<Day> = {};
	const current = edits.get(day);
	const main = current?.sessions.find((s) => !s.nap);
	if (main) {
		result.start = main.start;
		result.wake = main.wake;
		result.inBed = (Date.parse(main.wake) - Date.parse(main.start)) / 60000;
		result.sleep = result.inBed - main.awake;
		result.awake = main.awake;
		// Stages measured for the original interval cannot describe a manual correction.
		result.deep = undefined;
		result.light = undefined;
		result.rem = undefined;
	}
	if (current?.freeDay != null) result.freeDay = current.freeDay;
	const previous = edits.get(shift(day, -1));
	const naps = previous?.sessions.filter((s) => s.nap) ?? [];
	if (previous?.noNaps || naps.length)
		result.nap = naps.reduce(
			(n, s) =>
				n + (Date.parse(s.wake) - Date.parse(s.start)) / 60000 - s.awake,
			0,
		);
	return result;
}

export function planNight(
	days: Daily[],
	base: number,
	wake: string,
	edit?: SleepEdit,
) {
	const recent = days.slice(-5);
	const debt =
		recent.length === 5 && recent.every((d) => d.sleep.minutes !== null)
			? recent.reduce(
					(n, d) => n + Math.max(0, base - (d.sleep.minutes ?? 0)),
					0,
				)
			: null;
	const strain = days.at(-1)?.strain;
	const naps = edit?.sessions.filter((s) => s.nap) ?? [];
	const nap =
		naps.length || edit?.noNaps
			? naps.reduce(
					(n, s) =>
						n + (Date.parse(s.wake) - Date.parse(s.start)) / 60000 - s.awake,
					0,
				)
			: null;
	const target = Math.round(
		clip(
			base +
				Math.min(rules.debtCap, (debt ?? 0) * rules.debtFactor) +
				Math.min(rules.strainCap, (strain ?? 0) * rules.strainFactor) -
				(nap ?? 0),
			Math.min(base, 360),
			Math.max(600, base),
		),
	);
	const time = (minutes: number) =>
		new Date(Date.parse(`2000-01-02T${wake}:00Z`) - minutes * 60000)
			.toISOString()
			.slice(11, 16);
	return {
		target,
		bedtime: time(target),
		earlier: time(target + 20),
		debt,
		strain,
		nap,
	};
}
