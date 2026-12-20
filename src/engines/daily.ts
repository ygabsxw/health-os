import { z } from "zod";
import {
	clip,
	type Day,
	daySchema,
	defaults,
	localDay,
	report,
	rules,
	type Settings,
	settingsSchema,
	shift,
	version,
} from "./contracts.ts";
import { load } from "./load.ts";
import { schedule } from "./schedule.ts";

export function median(values: number[]) {
	const a = [...values].sort((x, y) => x - y);
	if (!a.length) return null;
	return (
		((a[Math.floor((a.length - 1) / 2)] as number) +
			(a[Math.floor(a.length / 2)] as number)) /
		2
	);
}
const bound = (n: number) => clip(n, -rules.zLimit, rules.zLimit);
function baseline(
	history: Day[],
	day: Day,
	read: (d: Day) => number | undefined,
	floor: number,
	minDays: number = rules.minDays,
) {
	const samples = history.map(read).filter((v): v is number => v !== undefined);
	const center = median(samples);
	const mad =
		center === null ? null : median(samples.map((v) => Math.abs(v - center)));
	const x = read(day);
	return {
		n: samples.length,
		median: center,
		mad,
		provisional: samples.length >= minDays && samples.length < rules.minDays,
		z:
			x === undefined ||
			center === null ||
			mad === null ||
			samples.length < minDays
				? null
				: bound((x - center) / Math.max(rules.madScale * mad, floor)),
	};
}
function recovery(
	day: Day,
	history: Day[],
	c: Settings,
	minDays: number = rules.minDays,
) {
	const f = rules.floors;
	const baselines = {
		logHrv: baseline(
			history,
			day,
			(d) => (d.rmssdMs === undefined ? undefined : Math.log(d.rmssdMs)),
			f.logHrv,
			minDays,
		),
		rhr: baseline(history, day, (d) => d.rhr, f.rhr, minDays),
		temperature: baseline(
			history,
			day,
			(d) => d.temperature,
			f.temperature,
			minDays,
		),
		respiration: baseline(
			history,
			day,
			(d) => d.respiration,
			f.respiration,
			minDays,
		),
	};
	const other = [baselines.temperature.z, baselines.respiration.z].filter(
		(n): n is number => n !== null,
	);
	const signals = {
		hrv: baselines.logHrv.z,
		rhr: baselines.rhr.z === null ? null : -baselines.rhr.z,
		sleep:
			day.sleep === undefined
				? null
				: bound((Math.min(day.sleep, c.base) - c.base) / rules.sleepScaleMin),
		other: other.length
			? -other.reduce((s, n) => s + Math.abs(n), 0) / other.length
			: null,
		check:
			day.energy === undefined || day.fatigue === undefined
				? null
				: bound((day.energy - day.fatigue) / rules.checkScale),
	};
	function score(model: keyof typeof rules.weights) {
		const weights = rules.weights[model];
		let sum = 0,
			weight = 0;
		for (const key of Object.keys(signals) as (keyof typeof signals)[]) {
			const z = signals[key];
			if (z !== null) {
				sum += weights[key] * z;
				weight += weights[key];
			}
		}
		const coverage = Math.round(weight * 100) / 100;
		const reasons = [];
		if (signals.hrv === null)
			reasons.push(
				day.rmssdMs === undefined
					? "Falta RMSSD noturno confirmado."
					: "Base de HRV em formação.",
			);
		if (signals.rhr === null)
			reasons.push(
				day.rhr === undefined
					? "Falta FC de repouso."
					: "Base de repouso em formação.",
			);
		if (coverage < rules.minSignals)
			reasons.push("Menos de 70% dos sinais ponderados.");
		const value = reasons.length
			? null
			: 100 / (1 + Math.exp(-(rules.offset + (rules.slope * sum) / weight)));
		if (
			value !== null &&
			(baselines.logHrv.provisional || baselines.rhr.provisional)
		)
			reasons.push("Base fisiológica em formação (< 14 dias).");
		if (value !== null && model === "B" && signals.check === null)
			reasons.push("Sem check-in completo.");
		return report(value, "pontos", coverage, reasons);
	}
	return { A: score("A"), B: score("B"), C: score("C"), signals, baselines };
}
function sleep(day: Day, history: Day[], c: Settings, timezone: string) {
	const nights = history.filter(
		(d) => d.day >= shift(day.day, -rules.debtDays) && d.sleep !== undefined,
	);
	const debt =
		nights.length === rules.debtDays
			? nights.reduce(
					(n, d) => n + Math.max(0, c.base - (d.sleep as number)),
					0,
				)
			: null;
	const goal =
		debt === null || day.nap === undefined || day.priorStrain === undefined
			? null
			: clip(
					c.base +
						Math.min(rules.debtCap, rules.debtFactor * debt) +
						Math.min(rules.strainCap, rules.strainFactor * day.priorStrain) -
						day.nap,
					c.minimum,
					c.maximum,
				);
	function performance(target: number | null) {
		const reasons = [];
		if (day.sleep === undefined) reasons.push("Sem duração do sono.");
		if (target === null)
			reasons.push(
				"São necessárias cinco noites, carga prévia e informação de cochilos.",
			);
		return {
			...report(
				target === null || day.sleep === undefined
					? null
					: Math.min(100, (100 * day.sleep) / target),
				"%",
				reasons.length ? 0 : 1,
				reasons,
			),
			target,
		};
	}
	const efficiency =
		day.inBed && day.sleep !== undefined ? (100 * day.sleep) / day.inBed : null;
	const sched = schedule([...history, day], timezone);
	// Composite Sleep Quality Score (50% duration vs target, 25% efficiency, 15% deep+REM share, 10% regularity).
	const durationRatio =
		day.sleep !== undefined && c.base > 0
			? Math.min(100, (100 * day.sleep) / c.base)
			: null;
	const restorativeRatio =
		day.sleep &&
		day.sleep > 0 &&
		(day.deep !== undefined || day.rem !== undefined)
			? Math.min(
					100,
					(((day.deep ?? 0) + (day.rem ?? 0)) / day.sleep / 0.45) * 100,
				)
			: null;
	const regularityScore =
		sched.variability !== null
			? clip(100 - (sched.variability / 90) * 100, 0, 100)
			: null;
	const parts: Array<[number | null, number]> = [
		[durationRatio, 0.5],
		[efficiency !== null ? clip(efficiency, 0, 100) : null, 0.25],
		[restorativeRatio, 0.15],
		[regularityScore, 0.1],
	];
	let qSum = 0;
	let qWeight = 0;
	for (const [val, w] of parts) {
		if (val !== null) {
			qSum += val * w;
			qWeight += w;
		}
	}
	const quality =
		durationRatio !== null && qWeight > 0 ? Math.round(qSum / qWeight) : null;
	return {
		fixed: performance(c.base),
		dynamic: performance(goal),
		quality,
		debt,
		nights: nights.length,
		start: day.start ?? null,
		wake: day.wake ?? null,
		schedule: sched,
		minutes: day.sleep ?? null,
		inBed: day.inBed ?? null,
		efficiency,
		waso: day.waso ?? null,
		awake: day.awake ?? null,
		nap: day.nap ?? null,
		deep: day.deep ?? null,
		light: day.light ?? null,
		rem: day.rem ?? null,
	};
}

// Inputs are complete daily snapshots. Only the last revision known at each cutoff wins.
export type Snapshot = { input: Day; availableAt: string; source: string };
export function backfill(
	snapshots: Snapshot[],
	from: string,
	to: string,
	asOf: string,
	timezone: string,
	settings: Settings = defaults,
	options?: { provisionalMinDays?: number },
) {
	const minDaysNeeded = Math.max(
		1,
		Math.min(
			rules.minDays,
			Math.trunc(options?.provisionalMinDays ?? rules.minDays),
		),
	);
	const c = settingsSchema.parse(settings);
	z.iso.datetime({ offset: true }).parse(asOf);
	const today = localDay(new Date(asOf), timezone);
	z.iso.date().parse(from);
	z.iso.date().parse(to);
	if (
		from > to ||
		to > today ||
		Date.parse(to) - Date.parse(from) > 365 * 86400000
	)
		throw Error("invalid_window");
	const events = snapshots
		.map((s) => {
			z.iso.datetime({ offset: true }).parse(s.availableAt);
			if (
				s.input.wake &&
				(Date.parse(s.input.wake) > Date.parse(s.availableAt) ||
					localDay(new Date(s.input.wake), timezone) !== s.input.day)
			)
				throw Error("invalid_night");
			return {
				...s,
				input: daySchema.parse(s.input),
				at: Date.parse(s.availableAt),
				known: localDay(new Date(s.availableAt), timezone),
			};
		})
		.filter((s) => s.at <= Date.parse(asOf))
		.sort((a, b) => a.at - b.at);
	const results = [];
	const latest = new Map<string, Snapshot>();
	let i = 0;
	for (let day = from; day <= to; day = shift(day, 1)) {
		while (i < events.length) {
			const s = events[i];
			if (!s || s.known > day) break;
			latest.set(s.input.day, {
				input: s.input,
				availableAt: s.availableAt,
				source: s.source,
			});
			i++;
		}
		const inputs = Array.from({ length: rules.baselineDays + 1 }, (_, j) =>
			latest.get(shift(day, j - rules.baselineDays)),
		).filter((s): s is Snapshot => !!s);
		const current = latest.get(day)?.input ?? { day };
		const history = inputs.filter((s) => s.input.day < day).map((s) => s.input);
		results.push({
			day,
			version,
			inputs,
			recovery: recovery(current, history, c, minDaysNeeded),
			sleep: sleep(current, history, c, timezone),
			load: load(current, c),
		});
	}
	return results;
}
export type Result = ReturnType<typeof backfill>[number];
