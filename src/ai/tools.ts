import type { Query } from "../db/connection.ts";
import { reportDays } from "../db/insights.ts";
import { compute, selection } from "../db/lab.ts";
import { garminDaily, maxGarminHr } from "../db/records.ts";
import { trainingLibrary } from "../db/training.ts";
import { defaults, shift } from "../engines/contracts.ts";
import { median } from "../engines/daily.ts";
import { association, average } from "../engines/insights.ts";
import { summarize } from "../engines/overview.ts";
import { muscles, trainingSummary } from "../engines/training.ts";
import type { AiCategory, AiToolName } from "../validation/ai.ts";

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
	}>;
};

export type HabitImpactResult = {
	windowDays: number;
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
	const envMaxHr = Number(process.env.USER_MAX_HR);
	const observedHr = Math.max(
		fitMaxHr ?? 0,
		...[...garminByDay.values()].flatMap((g) =>
			g.activities.map((a) => a.avgHr ?? 0),
		),
	);
	const maxHr =
		Number.isFinite(envMaxHr) && envMaxHr >= 120 && envMaxHr <= 230
			? Math.round(envMaxHr)
			: observedHr > 190
				? Math.min(220, Math.ceil(observedHr))
				: 190;
	const restMedian = median(
		[...garminByDay.values()]
			.map((g) => g.restingHeartRate)
			.filter((n): n is number => n !== null && n < maxHr),
	);
	const cardioSettings = {
		...defaults,
		maxHr,
		restHr: restMedian !== null ? Math.round(restMedian) : null,
		banister: "first" as const,
		references: { edwards: 100, exponential: 150, banister: 85 },
	};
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
			Math.min(days, 14),
			now,
			timezone,
		));
	return {
		days: rows.slice(-7).map((row) => ({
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
	return lib.items;
}

export async function getMuscleLoad(
	q: Query,
	now: Date,
	precomputedItems?: Awaited<ReturnType<typeof loadWorkouts>>,
): Promise<MuscleLoadResult> {
	const items = precomputedItems ?? (await loadWorkouts(q));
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
	precomputedItems?: Awaited<ReturnType<typeof loadWorkouts>>,
): Promise<WorkoutProgressResult> {
	const [items, rows] = await Promise.all([
		precomputedItems ? Promise.resolve(precomputedItems) : loadWorkouts(q),
		precomputedRows
			? Promise.resolve(precomputedRows)
			: computeOverviewWindow(q, owner, end, Math.min(days, 14), now, timezone),
	]);
	const summary = trainingSummary(items, now.getTime());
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
		topRecords: summary.records.slice(0, 6).map((r) => ({
			exercise: r.exercise,
			maxKg: r.kg,
			estimated1Rm: round1(r.estimate),
		})),
	};
}

export async function getHabitImpact(
	q: Query,
	owner: string,
	end: string,
	days: number,
	now: Date,
	timezone: string,
	includeNutrition: boolean,
): Promise<HabitImpactResult> {
	const from = shift(end, -(days - 1));
	const { records } = await reportDays(q, owner, from, end, now, timezone);
	const sleepVsEnergy = association(records, "sleepMinutes", "energy", 0);
	const srpeVsNextSleep = association(records, "srpe", "sleepMinutes", 1);
	return {
		windowDays: days,
		averages: {
			sleepMinutes: round1(average(records, "sleepMinutes").value),
			energy: round1(average(records, "energy").value),
			fatigue: round1(average(records, "fatigue").value),
			recovery: round1(average(records, "recovery").value),
			workouts: round1(average(records, "workouts").value),
			srpe: round1(average(records, "srpe").value),
			calories: includeNutrition
				? round1(average(records, "calories").value)
				: null,
			waterMl: includeNutrition
				? round1(average(records, "waterMl").value)
				: null,
			creatineG: includeNutrition
				? round1(average(records, "creatineG").value)
				: null,
		},
		caffeineDays: records
			.filter((r) => r.entry?.caffeineMg != null)
			.map((r) => ({ day: r.day, mg: r.entry?.caffeineMg ?? 0 }))
			.slice(-7),
		restDays: records
			.filter((r) => r.entry?.rest)
			.map((r) => r.day)
			.slice(-7),
		associations: [
			{
				label: "Duração do sono vs Energia no mesmo dia",
				n: sleepVsEnergy.n,
				spearmanRho:
					sleepVsEnergy.value !== null
						? Math.round(sleepVsEnergy.value * 100) / 100
						: null,
			},
			{
				label: "Carga sRPE vs Duração do sono seguinte",
				n: srpeVsNextSleep.n,
				spearmanRho:
					srpeVsNextSleep.value !== null
						? Math.round(srpeVsNextSleep.value * 100) / 100
						: null,
			},
		],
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
	if (
		/hábit|habit|cafe|café|água|agua|creatina|caloria|diário|diario|nutri|alimenta|descanso|correla/.test(
			text,
		)
	)
		selected.add("getHabitImpact");

	if (!selected.size) {
		return [
			"getRecoveryTrend",
			"getSleepStatistics",
			"getMuscleLoad",
			"getWorkoutProgress",
			"getHabitImpact",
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
	const includeNutrition = allowed.has("nutrition");
	const needsOverview =
		toolsUsed.includes("getRecoveryTrend") ||
		toolsUsed.includes("getSleepStatistics") ||
		toolsUsed.includes("getWorkoutProgress");
	const needsWorkouts =
		toolsUsed.includes("getMuscleLoad") ||
		toolsUsed.includes("getWorkoutProgress");

	const [sharedRows, sharedWorkouts, habitImpact] = await Promise.all([
		needsOverview
			? computeOverviewWindow(q, owner, end, days, now, timezone)
			: Promise.resolve(undefined),
		needsWorkouts ? loadWorkouts(q) : Promise.resolve(undefined),
		toolsUsed.includes("getHabitImpact")
			? getHabitImpact(q, owner, end, days, now, timezone, includeNutrition)
			: Promise.resolve(null),
	]);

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
		recoveryTrend,
		sleepStatistics,
		muscleLoad,
		workoutProgress,
		habitImpact,
	};
}
