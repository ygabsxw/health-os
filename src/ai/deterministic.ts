import type { AiFact, AiHypothesis, AiResponse } from "../validation/ai.ts";
import type { ToolBundle } from "./tools.ts";

export const AI_DISCLAIMER =
	"Análise informativa baseada apenas nos seus registros; não constitui diagnóstico nem orientação médica.";

const fmt = (value: number) =>
	new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(value);

function collectFacts(day: string, bundle: ToolBundle) {
	const facts: AiFact[] = [];
	const hypotheses: AiHypothesis[] = [];
	const actions: string[] = [];

	const latestRec = bundle.recoveryTrend?.days.at(-1);
	if (latestRec) {
		if (latestRec.recovery !== null) {
			facts.push({
				statement: `Recuperação em ${fmt(latestRec.recovery)} pontos (${latestRec.confidence}).`,
				source: "Motor de Recuperação",
				date: latestRec.day,
			});
		} else {
			const reason = latestRec.reasons[0] ?? "Sinais insuficientes.";
			facts.push({
				statement: `Recuperação ainda indisponível (${reason}).`,
				source: "Motor de Recuperação",
				date: latestRec.day,
			});
			if (reason.includes("HRV")) {
				hypotheses.push({
					statement:
						"A base de HRV noturna da Garmin está em formação (exige ao menos 3 dias).",
					basis: "Regra provisória de Recuperação",
				});
				actions.push(
					"Em Fontes, use Importar últimos 7 dias se quiser completar a base de HRV imediatamente.",
				);
			}
		}
		if (latestRec.hrvAvg !== null || latestRec.restingHeartRate !== null) {
			const parts = [
				latestRec.hrvAvg !== null ? `HRV ${fmt(latestRec.hrvAvg)} ms` : null,
				latestRec.restingHeartRate !== null
					? `FC de repouso ${Math.round(latestRec.restingHeartRate)} bpm`
					: null,
			].filter(Boolean);
			facts.push({
				statement: `Leituras fisiológicas registradas: ${parts.join(", ")}.`,
				source: "Garmin · Sinais diários",
				date: latestRec.day,
			});
		}
		if (latestRec.energy !== null || latestRec.fatigue !== null) {
			facts.push({
				statement: `Check-in subjetivo: energia ${latestRec.energy ?? "—"}/10, fadiga ${latestRec.fatigue ?? "—"}/10.`,
				source: "Check-in diário",
				date: latestRec.day,
			});
		} else if (latestRec.day === day) {
			actions.push(
				"Registre o Check-in de hoje (energia, fadiga, estresse e dor muscular) para calibrar o contexto subjetivo.",
			);
		}
	}

	const sleep = bundle.sleepStatistics?.latest;
	if (sleep) {
		facts.push({
			statement: `Último sono: ${sleep.minutes ?? "—"} min (${sleep.score !== null ? `${fmt(sleep.score)}%` : "sem nota"}, profundo ${sleep.deep ?? "—"} min, REM ${sleep.rem ?? "—"} min).`,
			source: "Garmin · Sono",
			date: sleep.day,
		});
		if (sleep.debt !== null && sleep.debt >= 60) {
			hypotheses.push({
				statement: `Déficit acumulado estimado de ${sleep.debt} min frente à meta de ${bundle.sleepStatistics?.targetMinutes ?? 465} min/noite.`,
				basis: "Soma de déficits recentes de sono",
			});
			actions.push(
				"Considere antecipar o horário de dormir hoje para reduzir o déficit de sono.",
			);
		}
	}

	const latestActivity = bundle.workoutProgress?.recentGarminActivities.at(-1);
	if (latestActivity) {
		facts.push({
			statement: `Atividade recente: ${latestActivity.name} (${latestActivity.minutes} min, FC média ${latestActivity.avgHr ?? "—"} bpm${latestActivity.strain !== null ? `, Strain ${fmt(latestActivity.strain)}` : ""}${latestActivity.fitSeriesAvailable ? ", série FIT confirmada" : ""}).`,
			source: "Garmin · Atividades",
			date: latestActivity.day,
		});
		if (latestActivity.strain !== null && latestActivity.strain >= 16) {
			hypotheses.push({
				statement: `Carga cardiovascular recente elevada (Strain ${fmt(latestActivity.strain)}) pode demandar maior foco em sono e recuperação.`,
				basis: "Modelo cardiovascular TRIMP/Strain",
			});
		}
	}

	const topMuscle = bundle.muscleLoad?.activeRegions[0];
	if (topMuscle) {
		facts.push({
			statement: `Região muscular com maior carga residual recente: ${topMuscle.region} (${fmt(topMuscle.sets)} séries, residual ${fmt(topMuscle.residual)}).`,
			source: "Treinos · Mapa muscular",
			date: day,
		});
	}

	if (bundle.habitImpact) {
		const { averages, associations } = bundle.habitImpact;
		const metricParts = [
			averages.sleepMinutes !== null
				? `sono médio ${Math.round(averages.sleepMinutes)} min`
				: null,
			averages.waterMl !== null
				? `água média ${Math.round(averages.waterMl)} mL`
				: null,
			averages.creatineG !== null
				? `creatina média ${fmt(averages.creatineG)} g`
				: null,
		].filter(Boolean);
		if (metricParts.length) {
			facts.push({
				statement: `Médias da janela (${bundle.habitImpact.windowDays}d): ${metricParts.join(", ")}.`,
				source: "Diário e relatórios",
				date: day,
			});
		}
		for (const item of associations) {
			if (item.spearmanRho !== null) {
				hypotheses.push({
					statement: `${item.label}: correlação observada ρ = ${fmt(item.spearmanRho)} em ${item.n} pares.`,
					basis: "Correlação descritiva de Spearman (não implica causalidade)",
				});
			}
		}
	}

	if (!actions.length) {
		actions.push(
			"Mantenha a consistência nos horários de sono e registre seus treinos ou dia de descanso no diário.",
		);
	}

	return {
		facts: facts.slice(0, 12),
		hypotheses: hypotheses.slice(0, 6),
		actions: [...new Set(actions)].slice(0, 6),
	};
}

function summarizeBriefing(day: string, facts: AiFact[], bundle: ToolBundle) {
	if (!facts.length) {
		return `Sem medições recentes suficientes até ${day}. Sincronize Garmin ou Apple Saúde em Fontes para gerar o briefing diário.`;
	}
	const sleep = bundle.sleepStatistics?.latest;
	const latestRec = bundle.recoveryTrend?.days.at(-1);
	const act = bundle.workoutProgress?.recentGarminActivities.at(-1);
	const parts: string[] = [];
	if (latestRec?.recovery !== null && latestRec?.recovery !== undefined) {
		parts.push(
			`Recuperação em ${fmt(latestRec.recovery)} pts (${latestRec.day}).`,
		);
	} else if (latestRec?.reasons[0]) {
		parts.push(`Recuperação indisponível (${latestRec.reasons[0]}).`);
	}
	if (sleep?.minutes != null) {
		parts.push(
			`Sono mais recente (${sleep.day}): ${sleep.minutes} min (${sleep.score !== null ? `${fmt(sleep.score)}%` : "sem nota"}).`,
		);
	}
	if (act) {
		parts.push(
			`Último treino (${act.day}): ${act.name}${act.strain !== null ? ` com Strain ${fmt(act.strain)}` : ""}.`,
		);
	}
	return (
		parts.join(" ") ||
		`Briefing consolidado para ${day} com base nos registros sincronizados.`
	);
}

export function buildDeterministicBriefing(
	day: string,
	bundle: ToolBundle,
	meta?: {
		fallbackReason?: string;
		quota?: { usedToday: number; limit: number };
	},
): AiResponse {
	const { facts, hypotheses, actions } = collectFacts(day, bundle);
	return {
		mode: "deterministic",
		provider: "local",
		model: "deterministic-v1",
		day,
		summary: summarizeBriefing(day, facts, bundle),
		facts,
		hypotheses,
		actions,
		toolsUsed: bundle.toolsUsed,
		disclaimer: AI_DISCLAIMER,
		...(meta?.quota ? { quota: meta.quota } : {}),
		...(meta?.fallbackReason ? { fallbackReason: meta.fallbackReason } : {}),
	};
}

export function buildDeterministicCoachAnswer(
	day: string,
	question: string,
	bundle: ToolBundle,
	meta?: {
		fallbackReason?: string;
		quota?: { usedToday: number; limit: number };
	},
): AiResponse {
	const { facts, hypotheses, actions } = collectFacts(day, bundle);
	const prefix = `Resposta determinística para "${question.slice(0, 80)}${question.length > 80 ? "…" : ""}": `;
	const summary =
		facts.length > 0
			? `${prefix}${summarizeBriefing(day, facts, bundle)}`
			: `Não há registros suficientes até ${day} nas ferramentas autorizadas para responder à pergunta sem extrapolar dados.`;
	return {
		mode: "deterministic",
		provider: "local",
		model: "deterministic-v1",
		day,
		summary: summary.slice(0, 1200),
		facts,
		hypotheses,
		actions,
		toolsUsed: bundle.toolsUsed,
		disclaimer: AI_DISCLAIMER,
		...(meta?.quota ? { quota: meta.quota } : {}),
		...(meta?.fallbackReason ? { fallbackReason: meta.fallbackReason } : {}),
	};
}
