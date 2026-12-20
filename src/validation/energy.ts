import { z } from "zod";
import type { EnergyEvent, Reading } from "../engines/energy.ts";

export const energyWindow = z.strictObject({
	day: z.iso.date().optional(),
	days: z.coerce.number().int().min(1).max(90).default(1),
});
export const energyChoice = z.strictObject({
	source: z.enum(["garmin", "health"]),
});
function bounded(value: unknown, min: number, max: number) {
	return typeof value === "number" && value >= min && value <= max
		? value
		: null;
}
function object(value: unknown) {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}
function utc(value: unknown) {
	if (
		typeof value === "number" &&
		Number.isSafeInteger(value) &&
		value >= 1e11 &&
		value <= 8.64e15
	)
		return value;
	if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(value))
		return null;
	const t = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(value) ? value : `${value}Z`);
	return Number.isFinite(t) ? t : null;
}

// Accept only timestamped pairs or a column identified by descriptors.
// The original report (including invalid/sentinel rows) stays in raw_records.
function series(
	rows: unknown,
	descriptors: unknown,
	metric: "bodybattery" | "heartrate" | "stress",
) {
	const result: Reading[] = [];
	if (!Array.isArray(rows)) return result;
	let index: number | null = null;
	if (Array.isArray(descriptors)) {
		for (const descriptor of descriptors) {
			const field = object(descriptor);
			if (
				typeof field?.key === "string" &&
				field.key.toLowerCase().replaceAll("_", "").startsWith(metric)
			) {
				index = bounded(field.index, 1, 20);
				break;
			}
		}
	}
	for (const row of rows) {
		if (!Array.isArray(row)) continue;
		const at = utc(row[0]);
		const numeric = row.slice(1).filter((v) => typeof v === "number");
		const raw =
			index !== null ? row[index] : numeric.length === 1 ? numeric[0] : null;
		const value =
			metric === "heartrate" ? bounded(raw, 1, 300) : bounded(raw, 0, 100);
		if (at !== null && value !== null) result.push({ at, value });
	}
	return result;
}
export type GarminRaw = {
	day: string;
	id: string;
	kind: string;
	payload: unknown;
	created: string;
};
export function energyTelemetry(records: GarminRaw[]) {
	const result = {
		battery: [] as Reading[],
		stress: [] as Reading[],
		heart: [] as Reading[],
		charged: null as number | null,
		drained: null as number | null,
		resting: null as number | null,
		events: [] as EnergyEvent[],
		morning: null as number | null,
	};
	for (const row of records) {
		for (const item of Array.isArray(row.payload)
			? row.payload
			: [row.payload]) {
			const data = object(item);
			if (!data) continue;
			switch (row.kind) {
				case "battery": {
					if (data.date !== undefined && data.date !== row.day) continue;
					result.battery.push(
						...series(
							data.bodyBatteryValuesArray,
							data.bodyBatteryValueDescriptorsArray,
							"bodybattery",
						),
					);
					result.stress.push(
						...series(
							data.stressValuesArray,
							data.stressValueDescriptorsArray,
							"stress",
						),
					);
					result.charged = bounded(data.charged, 0, 100);
					result.drained = bounded(data.drained, 0, 100);
					break;
				}
				case "heart":
					result.heart.push(
						...series(
							data.heartRateValues,
							data.heartRateValueDescriptors,
							"heartrate",
						),
					);
					result.resting ??= bounded(data.restingHeartRate, 1, 300);
					break;
				case "summary":
					result.resting =
						bounded(data.restingHeartRate, 1, 300) ?? result.resting;
					break;
				case "hrv":
					result.morning ??= Date.parse(row.created);
					break;
				case "sleep": {
					const start = utc(data.sleepStartTimestampGMT),
						end = utc(data.sleepEndTimestampGMT),
						seconds = bounded(data.sleepTimeSeconds, 1, 86400);
					if (
						start !== null &&
						end !== null &&
						end > start &&
						end - start <= 86400000 &&
						seconds !== null
					) {
						result.morning = end;
						result.events.push({
							start,
							end,
							kind: "sleep",
							source: "Garmin",
							efficiency: Math.min(1, (seconds * 1000) / (end - start)),
						});
					}
					break;
				}
				case "activities": {
					const start = utc(data.startTimeGMT),
						duration = bounded(data.duration, 1, 86400);
					if (start !== null && duration !== null)
						result.events.push({
							start,
							end: start + duration * 1000,
							source: "Garmin",
							kind: "activity",
							bpm: bounded(data.averageHR, 1, 300) ?? undefined,
						});
					break;
				}
			}
		}
	}
	return result;
}
