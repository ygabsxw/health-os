import { z } from "zod";
import type { Query } from "../db/connection.ts";
import { finish, type Job, raw } from "../db/records.ts";
import { download, GarminDiagnostic } from "../integrations/garmin.ts";
import type { GarminRequest } from "../validation/batches.ts";
import { HttpError } from "./security.ts";

const duration = z.int().min(0).max(86400).nullish();
const sleep = z.object({
	sleepTimeSeconds: duration,
	deepSleepSeconds: duration,
	lightSleepSeconds: duration,
	remSleepSeconds: duration,
	awakeSleepSeconds: duration,
});
function retryTime(header?: string | null) {
	const min = Date.now() + 60000;
	const date =
		header && /^\d+$/.test(header)
			? Date.now() + Number(header) * 1000
			: Date.parse(header ?? "");
	return new Date(
		Number.isFinite(date) && date < 8.64e15 ? Math.max(min, date) : min,
	);
}
export async function syncGarmin(q: Query, job: Job, input: GarminRequest) {
	const { day, endpoint } = input;
	const key = process.env.GARMIN_API_KEY?.trim();
	if (process.env.ENABLE_GARMIN !== "true" || !key) throw new HttpError(503);
	const today = new Intl.DateTimeFormat("sv-SE", {
		timeZone: process.env.APP_TIMEZONE || "America/Sao_Paulo",
	}).format(new Date());
	if (day > today || Date.parse(today) - Date.parse(day) > 30 * 86400000)
		throw new HttpError(400);
	if (
		(
			await q(
				"SELECT 1 FROM health.sync_jobs WHERE provider='garmin' AND retry_at>clock_timestamp() LIMIT 1",
			)
		).length
	)
		throw new HttpError(429);
	const fail = async (code: string, header?: string | null) => {
		await finish(q, job, 0, 0, undefined, code, retryTime(header));
		return {
			status: code === "rate_limit" ? 429 : 502,
			accepted: 0,
			duplicates: 0,
		};
	};
	// One bounded request per invocation. Persist cooldown before returning a redacted error.
	const result = await download(day, endpoint, key).catch((error: unknown) => {
		console.error("garmin_upstream_failed", {
			requestId: job.id,
			stage: error instanceof GarminDiagnostic ? error.stage : "unknown",
			reason: error instanceof GarminDiagnostic ? error.reason : "unknown",
			upstreamStatus:
				error instanceof GarminDiagnostic ? error.status : undefined,
		});
		return null;
	});
	if (!result) return fail("upstream");
	const { data, status, retryHeader } = result.response;
	if (data === undefined) {
		console.error("garmin_upstream_failed", {
			requestId: job.id,
			stage: result.exchanged ? "endpoint" : "token",
			upstreamStatus: status,
		});
		return fail(status === 429 ? "rate_limit" : "upstream", retryHeader);
	}
	const invalid = (reason: "shape" | "missing_fields" | "sleep_schema") => {
		console.error("garmin_invalid_response", {
			requestId: job.id,
			endpoint,
			reason,
		});
		return fail("invalid_response");
	};
	if (
		!data ||
		typeof data !== "object" ||
		(Array.isArray(data) &&
			data.some((v) => !v || typeof v !== "object" || Array.isArray(v)))
	)
		return invalid("shape");
	const fields = result.fields
		.split(" ")
		.map((path) => path.split(".")[0] as string);
	const records = Array.isArray(data) ? data : [data];
	if (
		records.some(
			(value) => !fields.some((field) => Object.hasOwn(value, field)),
		)
	)
		return invalid("missing_fields");
	const summary = endpoint === "sleep" ? sleep.safeParse(data) : null;
	if (summary && !summary.success) return invalid("sleep_schema");
	const id = await raw(q, job, "garmin", endpoint, day, data);
	if (id && summary?.success) {
		for (const [metric, value] of Object.entries(summary.data)) {
			if (value != null)
				await q(
					"INSERT INTO health.daily_metrics(owner_id,raw_id,local_day,metric,value,unit) VALUES($1,$2,$3,$4,$5,'s')",
					[job.owner, id, day, metric, value],
				);
		}
	}
	const accepted = id ? 1 : 0,
		duplicates = 1 - accepted;
	await finish(q, job, accepted, duplicates, day);
	return { status: 200, accepted, duplicates };
}
