import { SaxesParser } from "saxes";
import type { Sample } from "../validation/batches.ts";

export type AppleMetricName = Sample["metric"];

export type AppleMetricsXmlOptions = {
	fromDay?: string;
	onlyWatch?: boolean;
	maxRecords?: number;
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
};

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
	const maxRecords = options.maxRecords ?? 10000;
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
		if (seen.has(identity) || pending.length >= maxRecords) {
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

	if (typeof input === "string") {
		parser.write(input);
		parser.close();
	} else {
		const reader = input
			.stream()
			.pipeThrough(new TextDecoderStream("utf-8", { fatal: true }))
			.getReader();
		try {
			for (;;) {
				const chunk = await reader.read();
				if (chunk.done) break;
				parser.write(chunk.value);
			}
			parser.close();
		} finally {
			await reader.cancel().catch(() => {});
			reader.releaseLock();
		}
	}

	const records: Sample[] = [];
	const encoder = new TextEncoder();
	for (const item of pending) {
		const digest = await crypto.subtle.digest(
			"SHA-256",
			encoder.encode(item.identity),
		);
		const externalId = Array.from(new Uint8Array(digest), (b) =>
			b.toString(16).padStart(2, "0"),
		).join("");
		records.push({ ...item.sample, externalId });
		countsByMetric[item.sample.metric]++;
	}

	return { records, skipped, countsByMetric };
}
