import { SaxesParser } from "saxes";
import type { Sample } from "../validation/batches.ts";
import { healthXml } from "./health-zip.ts";

export type AppleMetricName = Sample["metric"];

export type AppleMetricsXmlOptions = {
	fromDay?: string;
	onlyWatch?: boolean;
	maxRecords?: number;
	onBatch?: (samples: Sample[]) => Promise<void>;
	nowMs?: number;
};

export type AppleMetricsXmlResult = {
	records: Sample[];
	skipped: number;
	countsByMetric: Record<AppleMetricName, number>;
};

const METRIC_MAP: Record<
	string,
	{ metric: AppleMetricName; unit: Sample["unit"]; max: number }
> = {
	HKQuantityTypeIdentifierHeartRate: {
		metric: "heartRate",
		unit: "count/min",
		max: 300,
	},
	HKQuantityTypeIdentifierRestingHeartRate: {
		metric: "restingHeartRate",
		unit: "count/min",
		max: 300,
	},
	HKQuantityTypeIdentifierHeartRateVariabilitySDNN: {
		metric: "hrvSDNN",
		unit: "ms",
		max: 5000,
	},
	HKQuantityTypeIdentifierStepCount: {
		metric: "steps",
		unit: "count",
		max: 1_000_000,
	},
	HKQuantityTypeIdentifierActiveEnergyBurned: {
		metric: "activeEnergy",
		unit: "kcal",
		max: 100_000,
	},
	HKQuantityTypeIdentifierOxygenSaturation: {
		metric: "spo2",
		unit: "%",
		max: 100,
	},
	HKQuantityTypeIdentifierRespiratoryRate: {
		metric: "respiration",
		unit: "count/min",
		max: 150,
	},
	HKQuantityTypeIdentifierAppleSleepingWristTemperature: {
		metric: "wristTemperature",
		unit: "degC",
		max: 60,
	},
};

const ASLEEP_VALUES = new Set([
	"HKCategoryValueSleepAnalysisAsleep",
	"HKCategoryValueSleepAnalysisAsleepUnspecified",
	"HKCategoryValueSleepAnalysisAsleepCore",
	"HKCategoryValueSleepAnalysisAsleepDeep",
	"HKCategoryValueSleepAnalysisAsleepREM",
]);

function parseTimestamp(value: string | undefined): string | null {
	const iso = value
		?.trim()
		.replace(" ", "T")
		.replace(/ ([+-]\d\d)(\d\d)$/, "$1:$2");
	if (!iso || !/(Z|[+-]\d\d:\d\d)$/.test(iso)) return null;
	const ms = Date.parse(iso);
	return Number.isFinite(ms) && ms >= 0 ? iso : null;
}

export async function parseAppleHealthMetricsXml(
	input: Blob | string,
	options: AppleMetricsXmlOptions = {},
): Promise<AppleMetricsXmlResult> {
	if (typeof input !== "string" && input.size > 512 * 1024 * 1024) {
		throw Error("size");
	}
	const fromDay = options.fromDay;
	const onlyWatch = options.onlyWatch ?? false;
	const send = options.onBatch;
	const maxRecords = options.maxRecords ?? (send ? Infinity : 10000);
	let processed = 0;
	const nowMs = options.nowMs ?? Date.now();

	const parser = new SaxesParser();
	const pending: Array<{
		identity: string;
		sample: Omit<Sample, "externalId">;
	}> = [];
	const seen = new Set<string>();
	const countsByMetric: Record<AppleMetricName, number> = {
		heartRate: 0,
		restingHeartRate: 0,
		hrvSDNN: 0,
		steps: 0,
		activeEnergy: 0,
		spo2: 0,
		respiration: 0,
		wristTemperature: 0,
		sleepMinutes: 0,
	};
	let skipped = 0;
	let depth = 0;

	parser.on("doctype", (dtd) => {
		if (dtd.length > 65536 || /<!ENTITY|\b(SYSTEM|PUBLIC)\b|%/i.test(dtd)) {
			throw Error("doctype");
		}
	});
	parser.on("closetag", () => {
		depth--;
	});
	parser.on("opentag", ({ name, attributes }) => {
		depth++;
		if (depth > 48 || (depth === 1 && name !== "HealthData")) {
			throw Error("xml");
		}
		if (depth !== 2 || name !== "Record") return;
		if (
			attributes.type === "HKCategoryTypeIdentifierSleepAnalysis" &&
			ASLEEP_VALUES.has(attributes.value ?? "")
		) {
			const sourceRaw =
				(attributes.sourceName ?? "").trim() || "apple-health-xml";
			if (onlyWatch && !/watch/i.test(sourceRaw)) {
				skipped++;
				return;
			}
			const start = parseTimestamp(attributes.startDate);
			const end = parseTimestamp(attributes.endDate);
			if (!start || !end) {
				skipped++;
				return;
			}
			const startMs = Date.parse(start);
			const endMs = Date.parse(end);
			const minutes = (endMs - startMs) / 60000;
			if (minutes <= 0 || minutes > 1440 || endMs > nowMs + 300_000) {
				skipped++;
				return;
			}
			const day = end.slice(0, 10);
			if (fromDay && day < fromDay) {
				skipped++;
				return;
			}
			const source = sourceRaw.slice(0, 80);
			const value = Math.round(minutes * 100) / 100;
			const identity = JSON.stringify([
				"sleepMinutes",
				start,
				end,
				value,
				source,
			]);
			if (seen.has(identity) || processed + pending.length >= maxRecords) {
				skipped++;
				return;
			}
			seen.add(identity);
			pending.push({
				identity,
				sample: {
					source,
					start,
					end,
					metric: "sleepMinutes",
					value,
					unit: "min",
				},
			});
			return;
		}
		const spec = METRIC_MAP[attributes.type ?? ""];
		if (!spec) return;

		const sourceRaw =
			(attributes.sourceName ?? "").trim() || "apple-health-xml";
		if (onlyWatch && !/watch/i.test(sourceRaw)) {
			skipped++;
			return;
		}
		const start = parseTimestamp(attributes.startDate);
		const end = parseTimestamp(attributes.endDate);
		if (
			!start ||
			!end ||
			Date.parse(end) < Date.parse(start) ||
			Date.parse(end) - Date.parse(start) > 86400000 ||
			Date.parse(end) > nowMs + 300_000
		) {
			skipped++;
			return;
		}
		const day = start.slice(0, 10);
		if (fromDay && day < fromDay) {
			skipped++;
			return;
		}

		let val = Number(attributes.value);
		const unit = attributes.unit;
		if (unit && unit !== spec.unit) {
			if (spec.metric === "activeEnergy" && unit === "kJ") val /= 4.184;
			else if (spec.metric === "hrvSDNN" && unit === "s") val *= 1000;
			else if (!(unit === "bpm" && spec.unit === "count/min")) {
				skipped++;
				return;
			}
		}
		if (!Number.isFinite(val)) {
			skipped++;
			return;
		}
		if (spec.metric === "spo2" && val > 0 && val <= 1) {
			val = Math.round(val * 10000) / 100;
		}
		if (spec.metric === "steps") {
			val = Math.round(val);
		}
		const minValid =
			spec.metric === "steps" || spec.metric === "activeEnergy" ? 0 : 1e-9;
		if (val < minValid || val > spec.max) {
			skipped++;
			return;
		}

		const source = sourceRaw.slice(0, 80);
		const identity = JSON.stringify([spec.metric, start, end, val, source]);
		if (seen.has(identity) || processed + pending.length >= maxRecords) {
			skipped++;
			return;
		}
		seen.add(identity);
		pending.push({
			identity,
			sample: {
				source,
				start,
				end,
				metric: spec.metric,
				value: val,
				unit: spec.unit,
			},
		});
	});

	const records: Sample[] = [];
	const encoder = new TextEncoder();
	async function flush(final = false) {
		while (pending.length >= 200 || (final && pending.length)) {
			const next = await Promise.all(
				pending.splice(0, 200).map(async (item) => {
					const digest = await crypto.subtle.digest(
						"SHA-256",
						encoder.encode(item.identity),
					);
					const externalId = Array.from(new Uint8Array(digest), (b) =>
						b.toString(16).padStart(2, "0"),
					).join("");
					countsByMetric[item.sample.metric]++;
					if (send) seen.delete(item.identity);
					return { ...item.sample, externalId };
				}),
			);
			if (send) await send(next);
			else records.push(...next);
			processed += next.length;
		}
	}
	if (typeof input === "string") parser.write(input);
	else {
		const bytes = new Uint8Array(await input.slice(0, 2).arrayBuffer());
		const stream = async () =>
			bytes[0] === 80 && bytes[1] === 75
				? healthXml(input, 512 * 1024 * 1024)
				: input.stream();
		// Validate the entire document and archive CRC before any network writes.
		if (send)
			await parseAppleHealthMetricsXml(input, {
				...options,
				onBatch: undefined,
				maxRecords: 0,
			});
		const reader = (await stream())
			.pipeThrough(new TextDecoderStream("utf-8", { fatal: true }))
			.getReader();
		try {
			for (;;) {
				const chunk = await reader.read();
				if (chunk.done) break;
				parser.write(chunk.value);
				if (send) await flush();
			}
		} finally {
			await reader.cancel().catch(() => {});
			reader.releaseLock();
		}
	}
	parser.close();
	await flush(true);
	return { records, skipped, countsByMetric };
}
