import {
	clip,
	type Day,
	report,
	rules,
	type Session,
	type Settings,
} from "./contracts.ts";

function integrate(session: Session, c: Settings) {
	let seconds = 0,
		beats = 0,
		edwards = 0,
		exponential = 0;
	const zones = [0, 0, 0, 0, 0, 0];
	let previous: Session["samples"][number] | undefined;
	for (const sample of session.samples) {
		const left = previous;
		previous = sample;
		if (
			!left ||
			left.artifact ||
			sample.artifact ||
			left.bpm === null ||
			sample.bpm === null
		)
			continue;
		const dt = sample.second - left.second;
		if (dt > c.gapSeconds) continue;
		seconds += dt;
		beats += left.bpm * dt;
		if (c.maxHr === null) continue;
		const zone = c.zones.filter(
			(p) => left.bpm !== null && left.bpm * 100 >= p * (c.maxHr ?? 0),
		).length;
		zones[zone] = (zones[zone] ?? 0) + dt / 60;
		edwards += (dt / 60) * (rules.zoneWeights.edwards[zone - 1] ?? 0);
		exponential += (dt / 60) * (rules.zoneWeights.exponential[zone - 1] ?? 0);
	}
	const ratio = seconds / session.durationSeconds;
	// Estimate total from a reported mean without reconstructing a time series or zones.
	if (session.averageBpm !== undefined && c.maxHr) {
		seconds = session.durationSeconds;
		beats = seconds * session.averageBpm;
		const zone = c.zones.filter(
			(p) => (session.averageBpm ?? 0) * 100 >= p * (c.maxHr ?? 0),
		).length;
		edwards = (seconds / 60) * (rules.zoneWeights.edwards[zone - 1] ?? 0);
		exponential =
			(seconds / 60) * (rules.zoneWeights.exponential[zone - 1] ?? 0);
	}
	const reserve =
		seconds && c.maxHr && c.restHr
			? clip((beats / seconds - c.restHr) / (c.maxHr - c.restHr), 0, 1)
			: null;
	const coeff = c.banister && rules.coefficients[c.banister];
	const banister =
		coeff && reserve !== null
			? (seconds / 60) * reserve * coeff.a * Math.exp(coeff.b * reserve)
			: null;
	return {
		seconds: ratio * session.durationSeconds,
		estimated: session.averageBpm !== undefined,
		ratio,
		zones,
		edwards,
		exponential,
		banister,
		srpe:
			session.rpe === undefined
				? null
				: (session.rpe * session.durationSeconds) / 60,
	};
}
export function strain(raw: number, reference: number) {
	return -21 * Math.expm1((Math.log(1 - 14 / 21) * raw) / reference);
}
export function load(day: Day, c: Settings) {
	const sessions = day.sessions ?? [];
	const parts = sessions.map((s) => integrate(s, c));
	const total = sessions.reduce((n, s) => n + s.durationSeconds, 0);
	const coverage = total
		? parts.reduce((n, s) => n + s.seconds, 0) / total
		: day.restDay
			? 1
			: 0;
	function model(name: keyof Settings["references"]) {
		const ref = c.references[name];
		const reason = day.restDay
			? null
			: !total
				? "Sem treino ou descanso confirmado."
				: !c.maxHr
					? "Configure a FC máxima."
					: name === "banister" && (!c.restHr || !c.banister)
						? "Defina FC de repouso e coeficientes."
						: parts.some((s) => !s.estimated && s.ratio < c.minCoverage)
							? "Cobertura insuficiente em uma sessão."
							: null;
		const value = reason ? null : parts.reduce((n, s) => n + (s[name] ?? 0), 0);
		return {
			...report(
				value,
				"TRIMP",
				coverage,
				reason
					? [reason]
					: parts.some((s) => s.estimated)
						? [
								"Inclui estimativa pela FC média. Cobertura indica apenas a série medida.",
							]
						: [],
			),
			strain: value !== null && ref !== null ? strain(value, ref) : null,
		};
	}
	const rated = parts.filter((s) => s.srpe !== null);
	const srpe =
		day.restDay || (total && rated.length === parts.length)
			? parts.reduce((n, s) => n + (s.srpe ?? 0), 0)
			: null;
	return {
		edwards: model("edwards"),
		exponential: model("exponential"),
		banister: model("banister"),
		srpe: report(
			srpe,
			"UA",
			parts.length ? rated.length / parts.length : coverage,
			srpe === null ? ["Duração ou RPE ausente."] : [],
		),
		zoneMinutes:
			c.maxHr && coverage > 0
				? parts.map((s) => (s.estimated ? null : s.zones))
				: null,
		sessions: parts.map((s, i) => {
			const scores = (["edwards", "exponential", "banister"] as const).map(
				(model) => {
					const value =
						c.maxHr && (s.estimated || s.ratio >= c.minCoverage)
							? s[model]
							: null;
					const reference = c.references[model];
					return {
						model,
						value,
						strain:
							value !== null && reference ? strain(value, reference) : null,
					};
				},
			);
			return {
				id: sessions[i]?.activityId,
				estimated: s.estimated,
				coverage: s.ratio,
				scores,
				zones: c.maxHr && !s.estimated ? s.zones : null,
			};
		}),
	};
}

// Daily TRIMP only. A rest day is an explicit zero, a gap resets the series unless maxGapDays allows short gaps.
export function loadTrend(
	values: (number | null)[],
	options?: { maxGapDays?: number },
) {
	const maxGap = Math.max(0, Math.trunc(options?.maxGapDays ?? 0));
	let recent: number[];
	if (maxGap === 0) {
		recent = values.slice(values.lastIndexOf(null) + 1) as number[];
	} else {
		let cut = 0;
		let run = 0;
		for (let i = 0; i < values.length; i++) {
			if (values[i] === null) {
				run++;
				if (run > maxGap) cut = i + 1;
			} else {
				run = 0;
			}
		}
		recent = values.slice(cut).map((v) => v ?? 0);
	}
	const ewma = (days: number) => {
		if (recent.length < days) return null;
		const seed = recent.slice(0, days).reduce((a, b) => a + b, 0) / days;
		return recent
			.slice(days)
			.reduce((a, b) => a + ((b - a) * 2) / (days + 1), seed);
	};
	const atl = ewma(7),
		ctl = ewma(42);
	const sum = (n: number) => recent.slice(-n).reduce((a, b) => a + b, 0);
	return {
		atl,
		ctl,
		tsb: ctl !== null && atl !== null ? ctl - atl : null,
		acwr: recent.length >= 28 && sum(28) > 0 ? (4 * sum(7)) / sum(28) : null,
		coverage: recent.length,
	};
}

// Compare only the two measured halves of a user-confirmed continuous effort.
export function halfHeartRate(session: Session) {
	const half = session.durationSeconds / 2;
	if (half < 600) return null;
	function mean(start: number, end: number) {
		let seconds = 0,
			beats = 0;
		for (let i = 1; i < session.samples.length; i++) {
			const a = session.samples[i - 1],
				b = session.samples[i];
			if (
				!a ||
				!b ||
				a.artifact ||
				b.artifact ||
				!a.bpm ||
				!b.bpm ||
				b.second - a.second > 30
			)
				continue;
			const left = Math.max(a.second, start),
				right = Math.min(b.second, end);
			if (right <= left) continue;
			const slope = (b.bpm - a.bpm) / (b.second - a.second);
			beats +=
				(right - left) * (a.bpm + slope * ((left + right) / 2 - a.second));
			seconds += right - left;
		}
		return seconds >= 0.8 * half ? beats / seconds : null;
	}
	const first = mean(0, half),
		second = mean(half, half * 2);
	return first && second
		? { first, second, change: 100 * (second / first - 1) }
		: null;
}
