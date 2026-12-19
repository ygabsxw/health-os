import { expect, test, vi } from "vitest";
import { buildDeterministicCoachAnswer } from "../src/ai/deterministic.ts";
import {
	getHabitImpact,
	getNutritionSummary,
	getWorkoutProgress,
	runAuthorizedTools,
	selectToolsForQuestion,
} from "../src/ai/tools.ts";
import type { Query } from "../src/db/connection.ts";
import { energyReport } from "../src/db/energy.ts";
import { type AiCategory, aiResponseSchema } from "../src/validation/ai.ts";
import { builtins, type JournalData } from "../src/validation/journal.ts";

vi.mock("../src/db/energy.ts", () => ({
	energyReport: vi.fn(async () => ({
		history: [{ day: "2026-01-04", health: 47, garmin: 36 }],
	})),
}));
const day = "2026-01-04";
const now = new Date(`${day}T12:00:00Z`);
const q: Query = async <T>() => [{ ready: true } as T];

test("energy projections require every class and never persist model runs", async () => {
	const question = "Como está minha bateria?";
	const run = (allowed: AiCategory[]) =>
		runAuthorizedTools(
			q,
			"owner",
			selectToolsForQuestion(question),
			allowed,
			day,
			7,
			now,
			"UTC",
		);
	const all: AiCategory[] = ["recovery", "habits", "training", "sleep"];
	for (const category of all) {
		const bundle = await run(all.filter((c) => c !== category));
		expect(bundle.energyHistory).toEqual(
			category === "recovery" ? null : [{ day, health: null, garmin: 36 }],
		);
	}
	const full = await run(all);
	expect(energyReport).toHaveBeenCalledWith(
		q,
		"owner",
		day,
		7,
		day,
		"UTC",
		now.toISOString(),
		false,
	);
	const answer = aiResponseSchema.parse(
		buildDeterministicCoachAnswer(day, question, full),
	);
	expect(answer.summary).toContain("47/100");
	expect(answer.summary).toContain("36/100");
});

const record = {
	day,
	entry: { text: "private", day, revision: 1, caffeineMg: 150, rest: true },
	sleepMinutes: 371,
	energy: 4,
	fatigue: 2,
	recovery: 85,
	workouts: 2,
	srpe: 124,
	calories: 731,
	waterMl: 2300,
	creatineG: 3,
	mealCount: 2,
	incompleteCalories: true,
};
test("nutrition excludes partial calorie totals and routes separately from habits", () => {
	expect(selectToolsForQuestion("Como foi minha alimentação?")).toEqual([
		"getNutritionSummary",
	]);
	expect(getNutritionSummary([record])).toMatchObject({
		averageLoggedKcal: null,
		averageWaterMl: 2300,
		meals: 2,
		calorieDays: 0,
	});
});

test("Journal compares explicit yes/no with next day HRV, respecting consent on legacy metrics and groups", () => {
	const journal: JournalData = {
		canSave: true,
		links: [],
		entries: ["2026-01-02", "2026-01-03"].map((d, i) => ({
			day: d,
			time: "12:00",
			revision: 1,
			id: String(i),
			body: {
				kind: "event",
				habit: builtins[0]?.id ?? "",
				value: i === 0,
				note: "private",
			},
		})),
		outcomes: {
			"2026-01-03": { hrv: 57, rhr: null, sleep: 466, recovery: null },
			[day]: { hrv: 43, rhr: null, sleep: 415, recovery: null },
		},
	};
	const run = (allowed: AiCategory[]) =>
		getHabitImpact([record], journal, day, 7, new Set(allowed));
	expect(run(["habits"])).toMatchObject({
		averages: {
			sleepMinutes: null,
			recovery: null,
			workouts: null,
			srpe: null,
			calories: null,
			waterMl: null,
			creatineG: null,
		},
		associations: [],
		restDays: [],
		caffeineDays: [],
		journal: [],
	});
	const result = run(["habits", "recovery"]);
	expect(result.journal).toEqual([
		{
			habit: "Meditação",
			nextDay: "hrv",
			yes: 1,
			no: 1,
			delta: 14,
			limited: true,
		},
	]);
	expect(JSON.stringify(result)).not.toContain("private");
	expect(run(["habits", "sleep"]).associations).toHaveLength(1);
	expect(run(["habits", "sleep", "training"]).associations).toHaveLength(2);
});

test("exercise progress ignores warm-ups and older sessions", async () => {
	const progress = await getWorkoutProgress(
		q,
		"owner",
		day,
		7,
		now,
		"UTC",
		[],
		["2026-01-02", "2026-01-03", "2025-12-01"].map((d, i) => ({
			kind: "strength",
			id: String(i),
			startedAt: `${d}T08:00:00Z`,
			minutes: 40,
			sets: [
				{ exercise: "Supino", kg: 50 + i * 5, reps: 8, warmup: false },
				{ exercise: "Supino", kg: 90, reps: 1, warmup: true },
			],
		})),
	);
	expect(progress.topRecords[0]).toMatchObject({
		maxKg: 55,
		first: { kg: 50, day: "2026-01-02" },
		last: { kg: 55, day: "2026-01-03" },
	});
});
