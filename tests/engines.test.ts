import { expect, test } from "vitest";
import { demo, demoSettings } from "../src/app/lab/demo.ts";
import {
	type Day,
	defaults,
	settingsSchema,
	shift,
} from "../src/engines/contracts.ts";
import { backfill, type Snapshot } from "../src/engines/daily.ts";
import { load, strain } from "../src/engines/load.ts";

const day = "2026-03-08",
	end = `${day}T23:59:59Z`;
function event(input: Day): Snapshot {
	return { input, availableAt: `${input.day}T12:00:00Z`, source: "synthetic" };
}
const standard = {
	rmssdMs: 50,
	rhr: 55,
	sleep: 465,
	temperature: 36,
	respiration: 14,
	energy: 5,
	fatigue: 5,
};
const history = Array.from({ length: 14 }, (_, i) =>
	event({ day: shift(day, -1 - i), ...standard }),
);
function run(input: Partial<Day>, previous = history) {
	const result = backfill(
		[...previous, event({ day, ...input })],
		day,
		day,
		end,
		"UTC",
	)[0];
	if (!result) throw Error();
	return result;
}
test("Recovery baseline excludes today, requires 14 prior days and stays deterministic at zero MAD", () => {
	const result = run(standard);
	expect(result).toEqual(run(standard));
	expect(result.recovery.B.value).toBeCloseTo(65.0219, 3);
	expect(result.recovery.C.coverage).toBe(1);
	expect(run(standard, history.slice(1)).recovery.B.value).toBeNull();
	expect(
		run(standard, [
			...history.slice(1),
			event({ ...standard, day: shift(day, -31) }),
		]).recovery.B.value,
	).toBeNull();
	expect(run({ ...standard, rhr: 100 }).recovery.signals.rhr).toBe(-3);
	expect(run({ ...standard, rmssdMs: 500 }).recovery.signals.hrv).toBe(3);
	expect(run({ ...standard, temperature: 35 }).recovery.B.value).toBe(
		run({ ...standard, temperature: 37 }).recovery.B.value,
	);
	expect(run({ ...standard, sleep: 540 }).recovery.B.value).toBe(
		result.recovery.B.value,
	);
	expect(run({ ...standard, energy: 10 }).recovery.B.value).toBeGreaterThan(
		65.1,
	);
	expect(run({ ...standard, energy: 10 }).recovery.A.value).toBe(
		result.recovery.A.value,
	);
});
test("missing signals renormalize only above threshold and never replace RMSSD", () => {
	const { A, B, C } = run({ rmssdMs: 50, rhr: 55 }).recovery;
	expect(A.coverage).toBe(0.75);
	expect(A.value).toBeCloseTo(65.02);
	expect(B.value).toBeNull();
	expect(C.value).toBe(A.value);
	expect(run({ ...standard, rmssdMs: undefined }).recovery.A.value).toBeNull();
	expect(run({ ...standard, rhr: undefined }).recovery.C.value).toBeNull();
	expect(
		run({ rmssdMs: 50, rhr: 55, energy: 6, fatigue: 4 }).recovery.B.coverage,
	).toBe(0.7);
	expect(
		run({ rmssdMs: 50, rhr: 55, energy: 6, fatigue: 4 }).recovery.B.value,
	).not.toBeNull();
});
test("future observations, late corrections and local midnight cannot leak into a prior date", () => {
	const next = shift(day, 1);
	const rows = [
		event({ day, sleep: 410 }),
		{ ...event({ day, sleep: 490 }), availableAt: `${next}T04:00:00Z` },
		event({ day: next, sleep: 500 }),
	];
	const result = backfill(
		rows,
		day,
		next,
		`${next}T23:00:00Z`,
		"America/New_York",
	);
	expect(result[0]?.sleep.minutes).toBe(410);
	expect(result[1]?.inputs[0]?.input.sleep).toBe(490);
	expect(
		backfill(rows, day, day, `${day}T11:00:00Z`, "UTC")[0]?.sleep.minutes,
	).toBeNull();
	expect(() => backfill(rows, day, next, end, "UTC")).toThrow();
});
test("sleep debt uses previous five nights, counts naps once and never imputes wake time or missing nights", () => {
	const previous = history.map((s) => event({ ...s.input, sleep: 435 }));
	const today = { sleep: 450, inBed: 500, nap: 20, priorStrain: 15 };
	const s = run(today, previous).sleep;
	expect(s.debt).toBe(150);
	expect(s.dynamic.target).toBe(550);
	expect(s.efficiency).toBe(90);
	expect(s.waso).toBeNull();
	expect(run(today, previous.slice(1)).sleep.dynamic.value).toBeNull();
	expect(run({ sleep: 600 }).sleep.fixed.value).toBe(100);
	expect(run({ sleep: 0 }).sleep.fixed.value).toBe(0);
	expect(run({}).sleep.fixed.value).toBeNull();
	expect(() => run({ sleep: 501, inBed: 500 })).toThrow();
});
const config = settingsSchema.parse({
	...defaults,
	maxHr: 200,
	restHr: 50,
	banister: "first",
	references: { ...defaults.references, edwards: 5 },
});
const session = {
	durationSeconds: 60,
	rpe: 5,
	samples: [
		{ second: 0, bpm: 180 },
		{ second: 10, bpm: 180 },
		{ second: 35, bpm: 180 },
		{ second: 60, bpm: 180 },
	],
};
test("irregular intervals, boundaries, Banister and nonlinear daily Strain", () => {
	const result = load({ day, sessions: [session, session] }, config);
	expect(result.edwards.value).toBeCloseTo(10);
	expect(result.edwards.strain).toBeCloseTo(strain(10, 5));
	expect(strain(5, 5)).toBeCloseTo(14);
	expect(result.exponential.value).toBeCloseTo(32);
	expect(result.banister.value).toBeCloseTo(
		2 * (130 / 150) * 0.64 * Math.exp((1.92 * 130) / 150),
	);
	expect(result.srpe.value).toBe(10);
	for (const [bpm, points] of [
		[99, 0],
		[100, 1],
		[120, 2],
		[140, 3],
		[160, 4],
		[180, 5],
		[200, 5],
	] as const) {
		const samples = session.samples.map((s) => ({ ...s, bpm }));
		expect(
			load({ day, sessions: [{ ...session, samples }] }, config).edwards.value,
		).toBeCloseTo(points);
	}
});
test("gaps and artifacts reduce coverage, no assumed HR parameters, rest is explicit", () => {
	const samples = [
		{ second: 0, bpm: 100 },
		{ second: 31, bpm: 110 },
		{ second: 35, bpm: 125, artifact: true },
		{ second: 40, bpm: 115 },
		{ second: 60, bpm: 160 },
	];
	const result = load({ day, sessions: [{ ...session, samples }] }, config);
	expect(result.edwards.coverage).toBeCloseTo(1 / 3);
	expect(result.edwards.value).toBeNull();
	expect(
		load({ day, sessions: [session] }, defaults).banister.value,
	).toBeNull();
	expect(load({ day }, defaults).edwards.value).toBeNull();
	expect(load({ day, restDay: true }, defaults).edwards.value).toBe(0);
	expect(() =>
		run({ sessions: [{ ...session, samples: samples.reverse() }] }),
	).toThrow();
});
test("demo isolates its inputs and compares all models", () => {
	const rows = demo(shift(day, -6), day, demoSettings);
	expect(rows.length).toBe(7);
	for (const r of rows) {
		expect(r.recovery.B.value).not.toBeNull();
		expect(r.sleep.dynamic.value).not.toBeNull();
		expect(r.load.banister.value).not.toBeNull();
	}
});

test("browser-only import validates the normalized contract, size, ambiguity and missing HRV", async () => {
	const { simulateFile } = await import("../src/app/lab/local.ts");
	function simulate(rows: unknown) {
		return simulateFile(
			new Blob([JSON.stringify(rows)]),
			day,
			day,
			end,
			"UTC",
			defaults,
		);
	}
	const [row] = await simulate([event({ day, sleep: 460, restDay: true })]);
	expect(row?.load.edwards.value).toBe(0);
	expect(row?.recovery.B.value).toBeNull();
	expect(row).not.toHaveProperty("inputs");
	await expect(simulate([event({ day }), event({ day })])).rejects.toThrow();
	await expect(
		simulate([{ ...event({ day }), input: { day, hrvSDNN: 30 } }]),
	).rejects.toThrow();
	await expect(simulate("x".repeat(4194304))).rejects.toThrow();
});

test("midpoint variability crosses midnight and requires both kinds of day for social jetlag", () => {
	const first = {
		day: "2026-03-07",
		start: "2026-03-06T20:00:00Z",
		wake: "2026-03-07T03:00:00Z",
		freeDay: false,
	};
	const second = {
		day,
		start: "2026-03-07T21:00:00Z",
		wake: "2026-03-08T04:00:00Z",
		freeDay: true,
	};
	const { schedule } = run(second, [event(first)]).sleep;
	expect(schedule.socialJetlag).toBeCloseTo(60);
	expect(schedule.variability).toBeCloseTo(30);
	expect(run(second, []).sleep.schedule.socialJetlag).toBeNull();
	expect(() => run({ ...second, wake: "2026-03-08T15:00:00Z" })).toThrow();
});
