import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, vi } from "vitest";
import type { Database, Query } from "../src/db/connection.ts";
import { energyReport } from "../src/db/energy.ts";
import { finish, raw } from "../src/db/records.ts";
import {
	type EnergyInput,
	energyDay,
	signalSpans,
} from "../src/engines/energy.ts";
import { energyApi } from "../src/server/energy.ts";
import { energyTelemetry } from "../src/validation/energy.ts";

const start = Date.parse("2025-05-15T03:00:00Z"),
	minute = 60000;
const empty: EnergyInput = {
	start,
	end: start + 1440 * minute,
	asOf: start + 90 * minute,
	battery: [],
	recovery: null,
	events: [],
	charged: 49,
	drained: null,
	resting: 52,
	maxHr: 190,
	checkins: [],
};
test("daily changes cannot seed a level and isolated signals cannot infer rest", () => {
	expect(energyDay(empty)).toMatchObject({
		seed: null,
		health: { current: null, charged: null },
		garmin: { current: null, charged: 49 },
	});
	expect(
		signalSpans(
			[
				{ at: start, value: 65 },
				{ at: start + 11 * minute, value: 68 },
			],
			"Garmin",
			"bpm",
			start,
		),
	).toEqual([]);
	expect(
		energyDay({ ...empty, recovery: { at: start, value: 0 } }),
	).toMatchObject({
		seed: "recovery",
		health: { current: 0, charged: null, coverage: 0 },
	});
});
test("bounded, exclusive intervals, exact duration, no future readings, independent of perceived energy", () => {
	const source = "Sintético";
	const input: EnergyInput = {
		...empty,
		battery: [
			{ at: start, value: 99 },
			{ at: start + 100 * minute, value: 55 },
		],
		events: [
			{ kind: "sleep", start, end: start + 30 * minute, source },
			{
				kind: "activity",
				start: start + 15 * minute,
				end: start + 21 * minute,
				source,
				rpe: 10,
			},
			{
				kind: "sensor",
				start: start + 15 * minute,
				end: start + 30 * minute,
				source,
				bpm: 55,
				stress: 10,
			},
			{
				kind: "sensor",
				start: start + 60 * minute,
				end: start + 90 * minute,
				source,
				bpm: 70,
				stress: 100,
			},
		],
	};
	const result = energyDay(input);
	expect(result).toMatchObject({
		seed: "garmin",
		health: {
			current: 98.5,
			charged: 2,
			drained: 2.5,
			peak: { value: 100 },
			coverage: 2 / 3,
		},
	});
	expect(result.health.points.filter((p) => p.gap)).toHaveLength(2);
	expect(result.garmin.points).toHaveLength(1);
	expect(energyDay({ ...input, checkins: [{ at: start, value: 0 }] })).toEqual(
		result,
	);
});
test("intraday Garmin pairs reject sentinels, ambiguous columns and invalid timestamps", () => {
	const raw = {
		id: randomUUID(),
		day: "2025-05-15",
		kind: "battery",
		created: "2025-05-15T03:00:00Z",
		payload: [
			{
				bodyBatteryValuesArray: [
					[start, 77],
					[start + 1, -1],
					[start + 2, 65, 90],
					[null, 0],
					[start + 3, null],
				],
			},
		],
	};
	expect(energyTelemetry([raw]).battery).toEqual([{ at: start, value: 77 }]);
});
test("synthetic database enforces ownership, permissions, history and idempotent versioned snapshots", async () => {
	const pg = new PGlite(),
		owner = randomUUID(),
		other = randomUUID(),
		origin = "http://localhost:3000";
	const db: Database = (id, work) =>
		pg.transaction(async (tx) => {
			await tx.query("SET LOCAL ROLE health_app");
			await tx.query("SELECT set_config('health.owner',$1,true)", [id]);
			const q: Query = async <T>(sql: string, args?: unknown[]) =>
				(await tx.query<T>(sql, args)).rows;
			return work(q);
		});
	const day = "2025-05-15",
		now = new Date("2030-01-02T12:00:00Z");
	function api(id: string | null, source?: string, host = origin) {
		return energyApi(
			new Request(
				source ? origin : `${origin}?day=${day}`,
				source
					? {
							method: "POST",
							headers: { origin: host, "content-type": "application/json" },
							body: JSON.stringify({ source }),
						}
					: {},
			),
			db,
			async () => id,
			now,
		);
	}
	try {
		for (const name of (await readdir("migrations"))
			.filter((n) => n.endsWith(".sql") && n <= "014_sleep.sql")
			.sort())
			await pg.exec(await readFile(`migrations/${name}`, "utf8"));
		vi.stubEnv("APP_ORIGIN", origin);
		vi.stubEnv("ENABLE_NEON_DB", "false");
		vi.stubEnv("APP_TIMEZONE", "America/Sao_Paulo");
		await db(owner, async (q) => {
			const job = {
				owner,
				id: randomUUID(),
				scope: "garmin" as const,
				batchId: "synthetic",
				digest: "a".repeat(64),
			};
			await raw(q, job, "garmin", "battery", day, [
				{
					bodyBatteryValuesArray: [
						[start, 70],
						[start + 5 * minute, 71],
					],
					charged: 1,
				},
			]);
			await raw(q, job, "garmin", "heart", day, {
				heartRateValues: [
					[start, 73],
					[start + 10 * minute, 80],
				],
			});
			await finish(q, job, 2, 0, day);
		});
		expect((await api(null)).status).toBe(401);
		expect((await api(owner, "garmin", "https://example.invalid")).status).toBe(
			403,
		);
		expect((await api(owner, "spoof")).status).toBe(400);
		const report = await db(owner, (q) =>
			energyReport(
				q,
				owner,
				day,
				7,
				"2030-01-02",
				"America/Sao_Paulo",
				now.toISOString(),
				true,
			),
		);
		expect(report.history).toHaveLength(7);
		expect(report).toMatchObject({
			primary: "health",
			health: { current: 69.75, drained: 0.25 },
			garmin: { current: 71 },
		});
		expect((await api(owner, "garmin")).status).toBe(200);
		expect((await api(owner, "garmin")).status).toBe(200);
		expect(await (await api(owner)).json()).toMatchObject({
			primary: "garmin",
		});
		expect(await (await api(other)).json()).toMatchObject({
			primary: "health",
			health: { current: null },
		});
		expect(
			await db(owner, (q) => q("SELECT * FROM health.energy_runs")),
		).toHaveLength(1);
		expect(
			await db(owner, (q) => q("SELECT * FROM health.energy_selections")),
		).toHaveLength(1);
		expect(
			await db(other, (q) => q("SELECT * FROM health.energy_runs")),
		).toHaveLength(0);
	} finally {
		vi.unstubAllEnvs();
		await pg.close();
	}
}, 30000);
