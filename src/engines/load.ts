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
		seconds,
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
						: parts.some((s) => s.ratio < c.minCoverage)
							? "Cobertura insuficiente em uma sessão."
							: null;
		const value = reason ? null : parts.reduce((n, s) => n + (s[name] ?? 0), 0);
		return {
			...report(value, "TRIMP", coverage, reason ? [reason] : []),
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
		zoneMinutes: c.maxHr && coverage > 0 ? parts.map((s) => s.zones) : null,
	};
}
