import type { Query } from "../db/connection.ts";
import { energyReport } from "../db/energy.ts";
import { reportDays } from "../db/insights.ts";
import { readJournal } from "../db/journal.ts";
import { compute, selection } from "../db/lab.ts";
import { garminDaily, maxGarminHr } from "../db/records.ts";
import { modelSettings, profile } from "../db/settings.ts";
import { trainingLibrary } from "../db/training.ts";
import { localDay, shift } from "../engines/contracts.ts";

import { association, average } from "../engines/insights.ts";
import { impact } from "../engines/journal.ts";
import { muscleSummary } from "../engines/muscle.ts";
import { estimateAdaptiveTdee } from "../engines/nutrition.ts";
import { summarize } from "../engines/overview.ts";
import { muscles, trainingSummary } from "../engines/training.ts";
import type { AiCategory, AiToolName } from "../validation/ai.ts";
import { catalog, clockTime, type JournalData } from "../validation/journal.ts";

export const ALL_AI_CATEGORIES: readonly AiCategory[] = [
	"recovery",
	"sleep",
	"training",
	"nutrition",
	"habits",
];

export const TOOL_CATEGORIES: Record<AiToolName, AiCategory> = {
	getRecoveryTrend: "recovery",
	getSleepStatistics: "sleep",
	getMuscleLoad: "training",
	getWorkoutProgress: "training",
	getHabitImpact: "habits",
	getTrainingCalendar: "training",
	getMuscleReadiness: "training",
	getNutritionSummary: "nutrition",
	getEnergyHistory: "recovery",
};

export type RecoveryTrendResult = {
	days: Array<{
		day: string;
		recovery: number | null;
		confidence: string;
		reasons: string[];
		hrvAvg: number | null;
		restingHeartRate: number | null;
		strain: number | null;
		energy: number | null;
		fatigue: number | null;
	}>;
};

export type SleepStatisticsResult = {
	targetMinutes: number;
	averageScore: number | null;
	averageMinutes: number | null;
	latest: {
		day: string;
		score: number | null;
		minutes: number | null;
		deep: number | null;
		light: number | null;
		rem: number | null;
		awake: number | null;
		debt: number | null;
		spo2Avg: number | null;
		respirationAvg: number | null;
	} | null;
	nightsWithData: number;
};

export type MuscleLoadResult = {
	activeRegions: Array<{
		region: string;
		sets: number;
		residual: number;
		jiuSessions: number;
	}>;
	totalManualSessions7d: number;
};

export type WorkoutProgressResult = {
	recentGarminActivities: Array<{
		day: string;
		name: string;
		minutes: number;
		avgHr: number | null;
		calories: number | null;
		fitSeriesAvailable: boolean;
		strain: number | null;
	}>;
	manualLoads7d: {
		strengthCount: number;
		strengthSrpe: number;
		giCount: number;
		giSrpe: number;
		nogiCount: number;
		nogiSrpe: number;
	};
	topRecords: Array<{
		exercise: string;
		maxKg: number;
		estimated1Rm: number | null;
		first: { day: string; kg: number } | null;
		last: { day: string; kg: number } | null;
	}>;
};

export type HabitImpactResult = {
	windowDays: number;
	journal: ReturnType<typeof journalComparisons>;
	averages: {
		sleepMinutes: number | null;
		energy: number | null;
		fatigue: number | null;
		recovery: number | null;
		workouts: number | null;
		srpe: number | null;
		calories: number | null;
		waterMl: number | null;
		creatineG: number | null;
	};
	caffeineDays: Array<{ day: string; mg: number }>;
	restDays: string[];
	associations: Array<{
		label: string;
		n: number;
		spearmanRho: number | null;
	}>;
};

export type ToolBundle = {
	toolsUsed: AiToolName[];
	energyHistory: Awaited<ReturnType<typeof getEnergyHistory>> | null;
	muscleReadiness: ReturnType<typeof getMuscleReadiness> | null;
	trainingCalendar: ReturnType<typeof getTrainingCalendar> | null;
	nutritionSummary: ReturnType<typeof getNutritionSummary> | null;
	recoveryTrend: RecoveryTrendResult | null;
	sleepStatistics: SleepStatisticsResult | null;
	muscleLoad: MuscleLoadResult | null;
	workoutProgress: WorkoutProgressResult | null;
	habitImpact: HabitImpactResult | null;
};

const round1 = (value: number | null) =>
	value === null ? null : Math.round(value * 10) / 10;

async function computeOverviewWindow(
	q: Query,
	owner: string,
	end: string,
	days: number,
	now: Date,
	timezone: string,
) {
	const from = shift(end, -(days - 1));
	const at = now.toISOString();
	const [{ models }, garminByDay, fitMaxHr] = await Promise.all([
		selection(q),
		garminDaily(q, from, end, at),
		maxGarminHr(q, at),
	]);
	const cardioSettings = modelSettings(
		(await profile(q)).goals,
		garminByDay,
		fitMaxHr,
	);
	const { results, checkins } = await compute(
		q,
		owner,
		from,
		end,
		at,
		timezone,
		cardioSettings,
		true,
		true,
	);
	return results.map((r) => {
		const checkin = checkins?.find((c) => c.day === r.day) ?? null;
		const parsedCheckin = checkin
			? {
					day: checkin.day,
					revision: checkin.revision,
					energy: checkin.energy,
					fatigue: checkin.fatigue,
					stress: checkin.stress,
					soreness: checkin.soreness,
				}
			: null;
		return summarize(r, models, parsedCheckin, garminByDay.get(r.day) ?? null);
	});
}

export async function getRecoveryTrend(
	q: Query,
	owner: string,
	end: string,
	days: number,
	now: Date,
	timezone: string,
	precomputedRows?: Awaited<ReturnType<typeof computeOverviewWindow>>,
): Promise<RecoveryTrendResult> {
	const rows =
		precomputedRows ??
		(await computeOverviewWindow(
			q,
			owner,
			end,
			Math.min(days, 30),
			now,
			timezone,
		));
	return {
		days: rows.slice(-days).map((row) => ({
			day: row.day,
			recovery: round1(row.recovery.value),
			confidence: row.recovery.confidence,
			reasons: row.recovery.reasons,
			hrvAvg: row.garmin?.hrvAvg ?? null,
			restingHeartRate: row.garmin?.restingHeartRate ?? null,
			strain: round1(row.strain),
			energy: row.checkin?.energy ?? null,
			fatigue: row.checkin?.fatigue ?? null,
		})),
	};
}

export async function getSleepStatistics(
	q: Query,
	owner: string,
	end: string,
	days: number,
	now: Date,
	timezone: string,
	precomputedRows?: Awaited<ReturnType<typeof computeOverviewWindow>>,
): Promise<SleepStatisticsResult> {
	const rows =
		precomputedRows ??
		(await computeOverviewWindow(q, owner, end, days, now, timezone));
	const withSleep = rows.filter(
		(r) => r.sleep.minutes !== null || r.sleep.score.value !== null,
	);
	const scores = withSleep
		.map((r) => r.sleep.score.value)
		.filter((v): v is number => v !== null);
	const mins = withSleep
		.map((r) => r.sleep.minutes)
		.filter((v): v is number => v !== null);
	const latestRow = withSleep.at(-1) ?? null;
	return {
		targetMinutes: rows.at(-1)?.sleep.target ?? 465,
		averageScore: scores.length
			? round1(scores.reduce((a, b) => a + b, 0) / scores.length)
			: null,
		averageMinutes: mins.length
			? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length)
			: null,
		latest: latestRow
			? {
					day: latestRow.day,
					score: round1(latestRow.sleep.score.value),
					minutes: latestRow.sleep.minutes,
					deep: latestRow.sleep.deep,
					light: latestRow.sleep.light,
					rem: latestRow.sleep.rem,
					awake: latestRow.sleep.awake,
					debt: latestRow.sleep.debt,
					spo2Avg: latestRow.garmin?.spo2Avg ?? null,
					respirationAvg: round1(latestRow.garmin?.respirationAvg ?? null),
				}
			: null,
		nightsWithData: withSleep.length,
	};
}

async function loadWorkouts(q: Query) {
	const [schema] = await q<{ ready: boolean }>(
		"SELECT to_regclass('health.workouts') IS NOT NULL AS ready",
	);
	const lib = await trainingLibrary(q, !!schema?.ready);
	return lib;
}

export async function getMuscleLoad(
	q: Query,
	now: Date,
	precomputedItems?: Awaited<ReturnType<typeof loadWorkouts>>["items"],
): Promise<MuscleLoadResult> {
	const items = precomputedItems ?? (await loadWorkouts(q)).items;
	const summary = trainingSummary(items, now.getTime());
	const activeRegions = [...summary.regions.entries()]
		.filter(([, val]) => val.sets > 0 || val.residual > 0.05 || val.jiu > 0)
		.map(([key, val]) => ({
			region: muscles[key],
			sets: round1(val.sets) ?? 0,
			residual: round1(val.residual) ?? 0,
			jiuSessions: val.jiu,
		}))
		.sort((a, b) => b.residual - a.residual);
	return {
		activeRegions,
		totalManualSessions7d:
			summary.loads.strength.count +
			summary.loads.gi.count +
			summary.loads.nogi.count,
	};
}

export async function getWorkoutProgress(
	q: Query,
	owner: string,
	end: string,
	days: number,
	now: Date,
	timezone: string,
	precomputedRows?: Awaited<ReturnType<typeof computeOverviewWindow>>,
	precomputedItems?: Awaited<ReturnType<typeof loadWorkouts>>["items"],
): Promise<WorkoutProgressResult> {
	const [items, rows] = await Promise.all([
		precomputedItems
			? Promise.resolve(precomputedItems)
			: loadWorkouts(q).then((lib) => lib.items),
		precomputedRows
			? Promise.resolve(precomputedRows)
			: computeOverviewWindow(q, owner, end, Math.min(days, 14), now, timezone),
	]);
	const from = shift(end, 1 - days);
	const windowItems = items
		.filter((item) => {
			const start = new Date(item.startedAt);
			const day = localDay(start, timezone);
			return (
				day >= from &&
				day <= end &&
				start.getTime() + item.minutes * 60000 <= now.getTime()
			);
		})
		.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
	const summary = trainingSummary(windowItems, now.getTime());
	const progression = new Map<string, { day: string; kg: number }[]>();
	for (const item of windowItems) {
		const day = localDay(new Date(item.startedAt), timezone);
		for (const r of trainingSummary([item], now.getTime()).records) {
			const key = r.exercise.normalize("NFC").toLocaleLowerCase("pt-BR");
			const series = progression.get(key) ?? [];
			series.push({ day, kg: r.kg });
			progression.set(key, series);
		}
	}
	const recentGarminActivities = rows.flatMap((row) =>
		(row.garmin?.activities ?? []).map((act) => ({
			day: row.day,
			name: act.name,
			minutes: Math.round(act.durationSec / 60),
			avgHr: act.avgHr !== null ? Math.round(act.avgHr) : null,
			calories: act.calories !== null ? Math.round(act.calories) : null,
			fitSeriesAvailable: (row.garmin?.fitActivities ?? 0) > 0,
			strain: round1(row.strain),
		})),
	);
	return {
		recentGarminActivities: recentGarminActivities.slice(-8),
		manualLoads7d: {
			strengthCount: summary.loads.strength.count,
			strengthSrpe: summary.loads.strength.srpe,
			giCount: summary.loads.gi.count,
			giSrpe: summary.loads.gi.srpe,
			nogiCount: summary.loads.nogi.count,
			nogiSrpe: summary.loads.nogi.srpe,
		},
		topRecords: summary.records.slice(0, 20).map((r) => {
			const series = progression.get(
				r.exercise.normalize("NFC").toLocaleLowerCase("pt-BR"),
			);
			return {
				first: series?.at(0) ?? null,
				last: series?.at(-1) ?? null,
				exercise: r.exercise,
				maxKg: r.kg,
				estimated1Rm: round1(r.estimate),
			};
		}),
	};
}

type Library = Awaited<ReturnType<typeof loadWorkouts>>;
type Records = Awaited<ReturnType<typeof reportDays>>["records"];
type Consent = ReadonlySet<AiCategory>;

export function getTrainingCalendar(
	lib: Library,
	end: string,
	days: number,
	zone: string,
) {
	const from = shift(end, 1 - days);
	const sessions = lib.items
		.map((item) => ({
			day: localDay(new Date(item.startedAt), zone),
			kind: item.kind,
			evening: clockTime(new Date(item.startedAt), zone) >= "18:00",
			minutes: item.minutes,
		}))
		.filter((s) => s.day >= from && s.day <= end)
		.sort((a, b) => a.day.localeCompare(b.day));
	const plans = (lib.plans ?? [])
		.filter((p) => p.day >= end && p.day <= shift(end, 6) && !p.cancelled)
		.map(({ day, kind, minutes, done }) => ({ day, kind, minutes, done }));
	return {
		from,
		end,
		manualCount: sessions.length,
		recentManual: sessions.slice(-14),
		plans: plans.slice(0, 14),
	};
}

export function getMuscleReadiness(lib: Library, now: Date) {
	return {
		model: lib.settings?.model ?? "exponential",
		regions: muscleSummary(lib.items, now.getTime(), lib.settings).slice(0, 8),
	};
}

export function getNutritionSummary(records: Records) {
	const meals = records.filter((r) => r.mealCount);
	const complete = meals.filter(
		(r) => !r.incompleteCalories && r.calories !== null,
	);
	return {
		from: records.at(0)?.day,
		to: records.at(-1)?.day,
		meals: meals.reduce((n, r) => n + r.mealCount, 0),
		mealDays: meals.length,
		calorieDays: complete.length,
		averageLoggedKcal: round1(average(complete, "calories").value),
		averageWaterMl: round1(average(records, "waterMl").value),
		averageCreatineG: round1(average(records, "creatineG").value),
		adaptiveTdee: estimateAdaptiveTdee(
			records.map((r) => ({
				day: r.day,
				calories: !r.incompleteCalories ? r.calories : null,
				weightKg: r.weightKg ?? null,
			})),
		),
	};
}

export async function getEnergyHistory(
	q: Query,
	owner: string,
	end: string,
	days: number,
	now: Date,
	zone: string,
	allowed: Consent,
	precomputed?: {
		computed?: Awaited<ReturnType<typeof compute>>;
		training?: Awaited<ReturnType<typeof trainingLibrary>>;
		maxHr?: number | null;
	},
) {
	if (!allowed.has("recovery")) return [];
	const [schema] = await q(
		"SELECT to_regclass('health.energy_selections') IS NOT NULL AS ready",
	);
	if (!schema?.ready) return [];
	const { history } = precomputed
		? await energyReport(
				q,
				owner,
				end,
				days,
				end,
				zone,
				now.toISOString(),
				false,
				precomputed,
			)
		: await energyReport(
				q,
				owner,
				end,
				days,
				end,
				zone,
				now.toISOString(),
				false,
			);
	const health =
		allowed.has("training") && allowed.has("sleep") && allowed.has("habits");
	return history.map((row) => ({
		day: row.day,
		garmin: row.garmin,
		health: health ? row.health : null,
	}));
}

function journalComparisons(
	data: JournalData | null,
	from: string,
	to: string,
	allowed: Consent,
) {
	if (!data || !allowed.has("habits")) return [];
	return catalog(data.entries)
		.flatMap((h) => {
			if (h.type !== "boolean" || h.paused) return [];
			const category: AiCategory | undefined = (
				{
					Sono: "sleep",
					Treino: "training",
					Recuperação: "recovery",
					Nutrição: "nutrition",
					Hidratação: "nutrition",
					Suplementos: "nutrition",
				} as Partial<Record<typeof h.group, AiCategory>>
			)[h.group];
			if (category && !allowed.has(category)) return [];
			const targets = ["energy", "hrv", "recovery", "sleep"] as const;
			return targets.flatMap((target) => {
				if (
					target !== "energy" &&
					!allowed.has(target === "sleep" ? "sleep" : "recovery")
				)
					return [];
				const result = impact(data, h, {
					from,
					to,
					lag: 1,
					weekday: "",
					modality: "",
					threshold: "",
					target,
				});
				return result.delta === null
					? []
					: [
							{
								habit: h.name,
								nextDay: target,
								yes: result.a.n,
								no: result.b.n,
								delta: round1(result.delta),
								limited: result.limited,
							},
						];
			});
		})
		.sort((a, b) => Math.min(b.yes, b.no) - Math.min(a.yes, a.no))
		.slice(0, 16);
}

export function getHabitImpact(
	records: Records,
	data: JournalData | null,
	end: string,
	days: number,
	allowed: Consent,
): HabitImpactResult {
	const sleep = allowed.has("sleep"),
		training = allowed.has("training"),
		nutrition = allowed.has("nutrition");
	const associations: HabitImpactResult["associations"] = [];
	function add(label: string, result: ReturnType<typeof association>) {
		associations.push({
			label,
			n: result.n,
			spearmanRho:
				result.value === null ? null : Math.round(result.value * 100) / 100,
		});
	}
	if (sleep)
		add(
			"Duração do sono vs Energia no mesmo dia",
			association(records, "sleepMinutes", "energy", 0),
		);
	if (sleep && training)
		add(
			"Carga sRPE vs Duração do sono seguinte",
			association(records, "srpe", "sleepMinutes", 1),
		);
	const mean = (metric: Parameters<typeof average>[1], enabled = true) =>
		enabled ? round1(average(records, metric).value) : null;
	return {
		windowDays: days,
		journal: journalComparisons(data, shift(end, 1 - days), end, allowed),
		averages: {
			sleepMinutes: mean("sleepMinutes", sleep),
			energy: mean("energy"),
			fatigue: mean("fatigue"),
			recovery: mean("recovery", allowed.has("recovery")),
			workouts: mean("workouts", training),
			srpe: mean("srpe", training),
			calories: mean("calories", nutrition),
			waterMl: mean("waterMl", nutrition),
			creatineG: mean("creatineG", nutrition),
		},
		caffeineDays: nutrition
			? records
					.flatMap((r) =>
						r.entry?.caffeineMg != null
							? [{ day: r.day, mg: r.entry.caffeineMg }]
							: [],
					)
					.slice(-7)
			: [],
		restDays: training
			? records
					.filter((r) => r.entry?.rest)
					.map((r) => r.day)
					.slice(-7)
			: [],
		associations,
	};
}

export function selectToolsForQuestion(question: string): AiToolName[] {
	const text = question.toLocaleLowerCase("pt-BR");
	const selected = new Set<AiToolName>();
	if (
		/recupera|recovery|hrv|prontid|cansa|fadiga|repouso|rhr|strain/.test(text)
	)
		selected.add("getRecoveryTrend");
	if (/sono|sleep|dorm|rem|profund|acord/.test(text))
		selected.add("getSleepStatistics");
	if (
		/múscul|muscul|peito|costas|ombro|perna|braç|brac|mapa|séri|seri/.test(text)
	)
		selected.add("getMuscleLoad");
	if (
		/treino|workout|carga|srpe|força|forca|1rm|record|garmin|jiu|futebol|luta|mma|volume/.test(
			text,
		)
	)
		selected.add("getWorkoutProgress");
	if (/hábit|habit|cafe|café|diário|diario|descanso|correla/.test(text))
		selected.add("getHabitImpact");

	if (/bateria|battery|energia/.test(text)) selected.add("getEnergyHistory");
	if (/prontid|readiness|múscul|muscul|recuperação muscular/.test(text))
		selected.add("getMuscleReadiness");
	if (/nutri|refei|alimenta|caloria|kcal|hidrat|água|agua|creatina/.test(text))
		selected.add("getNutritionSummary");
	if (/agenda|calend|planej|program|jiu|treinos/.test(text))
		selected.add("getTrainingCalendar");
	if (/supino|agachamento|remada|terra/.test(text))
		selected.add("getWorkoutProgress");
	if (/journal|medita|check-in/.test(text)) selected.add("getHabitImpact");
	if (!selected.size) {
		return [
			"getRecoveryTrend",
			"getSleepStatistics",
			"getMuscleLoad",
			"getWorkoutProgress",
			"getHabitImpact",
			"getEnergyHistory",
			"getMuscleReadiness",
			"getTrainingCalendar",
			"getNutritionSummary",
		];
	}
	return [...selected];
}

export async function runAuthorizedTools(
	q: Query,
	owner: string,
	requestedTools: AiToolName[],
	allowedCategories: readonly AiCategory[],
	end: string,
	days: number,
	now: Date,
	timezone: string,
): Promise<ToolBundle> {
	const allowed = new Set<AiCategory>(allowedCategories);
	const toolsUsed = requestedTools.filter((tool) =>
		allowed.has(TOOL_CATEGORIES[tool]),
	);
	const uses = (tool: AiToolName) => toolsUsed.includes(tool);
	const needsOverview =
		uses("getRecoveryTrend") ||
		uses("getSleepStatistics") ||
		uses("getWorkoutProgress");
	const needsCompute =
		needsOverview || uses("getHabitImpact") || uses("getNutritionSummary");
	const needsWorkouts =
		uses("getMuscleLoad") ||
		uses("getWorkoutProgress") ||
		uses("getTrainingCalendar") ||
		uses("getMuscleReadiness") ||
		uses("getHabitImpact");
	const from = shift(end, 1 - days);
	const at = now.toISOString();

	// Execute shared window queries ONCE across all authorized tools.
	const [sel, garminByDay, fitMaxHr, userProfile, lib] = await Promise.all([
		needsCompute ? selection(q) : Promise.resolve(null),
		needsCompute ? garminDaily(q, from, end, at) : Promise.resolve(null),
		needsCompute ? maxGarminHr(q, at) : Promise.resolve(null),
		needsCompute ? profile(q) : Promise.resolve(null),
		needsWorkouts ? loadWorkouts(q) : Promise.resolve(undefined),
	]);
	const cardioSettings =
		needsCompute && userProfile && garminByDay
			? modelSettings(userProfile.goals, garminByDay, fitMaxHr)
			: null;
	const sharedComputed =
		needsCompute && cardioSettings && sel
			? await compute(
					q,
					owner,
					from,
					end,
					at,
					timezone,
					cardioSettings,
					true,
					true,
					sel.models.load,
				)
			: undefined;
	const sharedRows =
		needsOverview && sharedComputed && sel && garminByDay
			? sharedComputed.results.map((r) => {
					const checkin =
						sharedComputed.checkins?.find((c) => c.day === r.day) ?? null;
					const parsedCheckin = checkin
						? {
								day: checkin.day,
								revision: checkin.revision,
								energy: checkin.energy,
								fatigue: checkin.fatigue,
								stress: checkin.stress,
								soreness: checkin.soreness,
							}
						: null;
					return summarize(
						r,
						sel.models,
						parsedCheckin,
						garminByDay.get(r.day) ?? null,
					);
				})
			: undefined;
	const [report, journal, energyHistory] = await Promise.all([
		uses("getHabitImpact") || uses("getNutritionSummary")
			? reportDays(q, owner, from, end, now, timezone, {
					computed: sharedComputed,
					models: sel?.models,
				})
			: null,
		uses("getHabitImpact")
			? readJournal(q, owner, from, end, timezone, now, {
					computed: sharedComputed,
					models: sel?.models,
					garmin: garminByDay ?? undefined,
					training: lib,
				})
			: null,
		uses("getEnergyHistory")
			? getEnergyHistory(
					q,
					owner,
					end,
					days,
					now,
					timezone,
					allowed,
					sharedComputed || lib
						? {
								computed: sharedComputed,
								training: lib,
								maxHr: userProfile?.goals.maxHr ?? null,
							}
						: undefined,
				)
			: null,
	]);
	const sharedWorkouts = lib?.items;
	const [recoveryTrend, sleepStatistics, muscleLoad, workoutProgress] =
		await Promise.all([
			toolsUsed.includes("getRecoveryTrend")
				? getRecoveryTrend(q, owner, end, days, now, timezone, sharedRows)
				: Promise.resolve(null),
			toolsUsed.includes("getSleepStatistics")
				? getSleepStatistics(q, owner, end, days, now, timezone, sharedRows)
				: Promise.resolve(null),
			toolsUsed.includes("getMuscleLoad")
				? getMuscleLoad(q, now, sharedWorkouts)
				: Promise.resolve(null),
			toolsUsed.includes("getWorkoutProgress")
				? getWorkoutProgress(
						q,
						owner,
						end,
						days,
						now,
						timezone,
						sharedRows,
						sharedWorkouts,
					)
				: Promise.resolve(null),
		]);
	return {
		toolsUsed,
		recoveryTrend: recoveryTrend
			? {
					days: recoveryTrend.days.map((row) => ({
						...row,
						reasons:
							allowed.has("sleep") &&
							allowed.has("habits") &&
							allowed.has("training")
								? row.reasons
								: [],
						strain: allowed.has("training") ? row.strain : null,
						energy: allowed.has("habits") ? row.energy : null,
						fatigue: allowed.has("habits") ? row.fatigue : null,
					})),
				}
			: null,
		sleepStatistics,
		muscleLoad,
		workoutProgress,
		habitImpact:
			report && uses("getHabitImpact")
				? getHabitImpact(report.records, journal, end, days, allowed)
				: null,
		nutritionSummary:
			report && uses("getNutritionSummary")
				? getNutritionSummary(report.records)
				: null,
		muscleReadiness:
			lib && uses("getMuscleReadiness") ? getMuscleReadiness(lib, now) : null,
		trainingCalendar:
			lib && uses("getTrainingCalendar")
				? getTrainingCalendar(lib, end, days, timezone)
				: null,
		energyHistory,
	};
}
