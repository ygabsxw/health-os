import { z } from "zod";
import { HttpError } from "../server/security.ts";
import { synthetic } from "./synthetic.ts";

const label = z
	.string()
	.min(1)
	.max(100)
	.regex(/^[^\p{C}]+$/u);
const timestamp = z.iso
	.datetime({ offset: true })
	.refine(
		(s) =>
			/(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(s) &&
			Date.parse(s) >= 0 &&
			Date.parse(s) <= Date.now() + 300000,
	);
const metrics = {
	heartRate: ["count/min", 300],
	restingHeartRate: ["count/min", 300],
	hrvSDNN: ["ms", 5000],
	steps: ["count", 1000000],
	activeEnergy: ["kcal", 100000],
	spo2: ["%", 100],
	respiration: ["count/min", 150],
	wristTemperature: ["degC", 60],
	sleepMinutes: ["min", 1440],
} as const;
const sample = z
	.strictObject({
		source: label,
		device: label.optional(),
		externalId: label.optional(),
		start: timestamp,
		end: timestamp,
		metric: z.enum([
			"heartRate",
			"restingHeartRate",
			"hrvSDNN",
			"steps",
			"activeEnergy",
			"spo2",
			"respiration",
			"wristTemperature",
			"sleepMinutes",
		]),
		value: z.number().finite().nonnegative(),
		unit: label,
	})
	.refine((r) => {
		const [unit, max] = metrics[r.metric],
			duration = Date.parse(r.end) - Date.parse(r.start);
		return (
			duration >= 0 &&
			duration <= 86400000 &&
			r.unit === unit &&
			r.value <= max &&
			(r.metric === "steps"
				? Number.isInteger(r.value)
				: r.metric === "activeEnergy" || r.value > 0)
		);
	});
const batchId = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
export const apple = z.strictObject({
	schemaVersion: z.literal(1),
	batchId,
	records: z.array(sample).min(1).max(200),
});
export type Sample = z.infer<typeof sample>;
export const garmin = z.strictObject({
	batchId,
	day: z.iso.date(),
	endpoint: z.enum([
		"hrv",
		"sleep",
		"heart",
		"summary",
		"stress",
		"oxygen",
		"battery",
		"vo2",
		"activities",
	]),
});
export type GarminRequest = z.infer<typeof garmin>;
export async function readBody(req: Request, limit = 131072) {
	if (
		req.headers.get("content-type")?.split(";")[0]?.trim() !==
			"application/json" ||
		req.headers.has("content-encoding")
	)
		throw new HttpError(415);
	if (Number(req.headers.get("content-length")) > limit)
		throw new HttpError(413);
	const chunks: Uint8Array[] = [];
	let size = 0;
	if (!req.body) throw new HttpError(400);
	for await (const chunk of req.body) {
		size += chunk.byteLength;
		if (size > limit) throw new HttpError(413);
		chunks.push(chunk);
	}
	try {
		return JSON.parse(
			new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
		) as unknown;
	} catch {
		throw new HttpError(400);
	}
}

export function syntheticOnly(input: unknown) {
	return synthetic.safeParse(input).success;
}
