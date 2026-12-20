import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Database, Query } from "../db/connection.ts";
import { canonical, finish, type Job, raw } from "../db/records.ts";
import { localDay, shift } from "../engines/contracts.ts";
import {
	download,
	exchangeToken,
	fetchActivityFile,
	fetchEndpoint,
	GarminDiagnostic,
} from "../integrations/garmin.ts";
import {
	type DecodedFitHeartRate,
	decodeFitHeartRate,
} from "../integrations/garmin-fit.ts";
import type { GarminRequest } from "../validation/batches.ts";
import { HttpError, sha } from "./security.ts";

export const GARMIN_AUTO_ENDPOINTS = [
	"sleep",
	"summary",
	"battery",
	"activities",
	"hrv",
	"oxygen",
	"vo2",
	"heart",
] as const;

export function isGarminConfigured() {
	return (
		process.env.ENABLE_GARMIN === "true" && !!process.env.GARMIN_API_KEY?.trim()
	);
}

const duration = z.int().min(0).max(86400).nullish();
const sleep = z.object({
	sleepTimeSeconds: duration,
	deepSleepSeconds: duration,
	lightSleepSeconds: duration,
	remSleepSeconds: duration,
	awakeSleepSeconds: duration,
});
const restingHr = z.object({
	restingHeartRate: z.number().gt(0).max(300).nullish(),
});

type SleepMetrics = z.infer<typeof sleep>;
type InvalidReason = "shape" | "missing_fields" | "sleep_schema";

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

function logUpstreamError(requestId: string, error: unknown) {
	console.error("garmin_upstream_failed", {
		requestId,
		stage: error instanceof GarminDiagnostic ? error.stage : "unknown",
		reason: error instanceof GarminDiagnostic ? error.reason : "unknown",
		upstreamStatus:
			error instanceof GarminDiagnostic ? error.status : undefined,
	});
}

async function hasCooldown(q: Query) {
	const rows = await q(
		"SELECT 1 FROM health.sync_jobs WHERE provider='garmin' AND retry_at>clock_timestamp() LIMIT 1",
	);
	return rows.length > 0;
}

function validateGarminPayload(
	endpoint: GarminRequest["endpoint"],
	fieldsStr: string,
	data: unknown,
):
	| {
			ok: true;
			sleepData: SleepMetrics | null;
			restingHeartRate: number | null;
	  }
	| { ok: false; reason: InvalidReason } {
	if (
		!data ||
		typeof data !== "object" ||
		(Array.isArray(data) &&
			data.some((v) => !v || typeof v !== "object" || Array.isArray(v)))
	)
		return { ok: false, reason: "shape" };
	const fields = fieldsStr
		.split(" ")
		.map((path) => path.split(".")[0] as string);
	const records = Array.isArray(data) ? data : [data];
	if (
		records.some(
			(value) => !fields.some((field) => Object.hasOwn(value, field)),
		)
	)
		return { ok: false, reason: "missing_fields" };
	const summary = endpoint === "sleep" ? sleep.safeParse(data) : null;
	if (summary && !summary.success) return { ok: false, reason: "sleep_schema" };
	const hrTarget = Array.isArray(data) ? data[0] : data;
	const hr =
		endpoint === "summary" || endpoint === "heart"
			? restingHr.safeParse(hrTarget)
			: null;
	return {
		ok: true,
		sleepData: summary?.success ? summary.data : null,
		restingHeartRate:
			hr?.success && hr.data.restingHeartRate != null
				? hr.data.restingHeartRate
				: null,
	};
}

async function storeGarminRecord(
	q: Query,
	job: Job,
	endpoint: GarminRequest["endpoint"],
	day: string,
	today: string,
	nowIso: string,
	data: unknown,
	sleepData: SleepMetrics | null,
	restingHeartRate: number | null,
) {
	const id = await raw(q, job, "garmin", endpoint, day, data);
	if (!id) return false;
	if (sleepData) {
		for (const [metric, value] of Object.entries(sleepData)) {
			if (value != null)
				await q(
					"INSERT INTO health.daily_metrics(owner_id,raw_id,local_day,metric,value,unit) VALUES($1,$2,$3,$4,$5,'s')",
					[job.owner, id, day, metric, value],
				);
		}
	}
	if (restingHeartRate != null) {
		const sampleAt = day === today ? nowIso : `${day}T12:00:00.000Z`;
		await q(
			`INSERT INTO health.samples(owner_id,raw_id,metric,observed_at,ended_at,local_day,unit,value,quality)
 VALUES($1,$2,'restingHeartRate',$3,$3,$4,'count/min',$5,'reported')`,
			[job.owner, id, sampleAt, day, restingHeartRate],
		);
	}
	return true;
}

export async function syncGarmin(q: Query, job: Job, input: GarminRequest) {
	const { day, endpoint } = input;
	const key = process.env.GARMIN_API_KEY?.trim();
	if (process.env.ENABLE_GARMIN !== "true" || !key) throw new HttpError(503);
	const now = new Date();
	const today = localDay(now, process.env.APP_TIMEZONE || "America/Sao_Paulo");
	if (day > today || Date.parse(today) - Date.parse(day) > 30 * 86400000)
		throw new HttpError(400);
	if (await hasCooldown(q)) throw new HttpError(429);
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
		logUpstreamError(job.id, error);
		return null;
	});
	if (!result) return fail("upstream");
	const { data, status, empty, retryHeader } = result.response;
	if (empty) {
		await finish(q, job, 0, 0, day);
		return { status: 200, accepted: 0, duplicates: 0 };
	}
	if (data === undefined) {
		console.error("garmin_upstream_failed", {
			requestId: job.id,
			stage: result.exchanged ? "endpoint" : "token",
			upstreamStatus: status,
		});
		return fail(status === 429 ? "rate_limit" : "upstream", retryHeader);
	}
	const validated = validateGarminPayload(endpoint, result.fields, data);
	if (!validated.ok) {
		console.error("garmin_invalid_response", {
			requestId: job.id,
			endpoint,
			reason: validated.reason,
		});
		return fail("invalid_response");
	}
	const stored = await storeGarminRecord(
		q,
		job,
		endpoint,
		day,
		today,
		now.toISOString(),
		data,
		validated.sleepData,
		validated.restingHeartRate,
	);
	const accepted = stored ? 1 : 0,
		duplicates = 1 - accepted;
	await finish(q, job, accepted, duplicates, day);
	return { status: 200, accepted, duplicates };
}

type CollectedItem = {
	day: string;
	endpoint: GarminRequest["endpoint"];
	data: unknown;
	sleepData: SleepMetrics | null;
	restingHeartRate: number | null;
};

type CollectedFit = DecodedFitHeartRate & {
	day: string;
	activityId: number;
};

export async function syncGarminBatch(
	db: Database,
	owner: string,
	options: {
		days?: number;
		offset?: number;
		endpoints?: readonly GarminRequest["endpoint"][];
		trigger: "manual" | "cron";
		now?: Date;
	},
) {
	const key = process.env.GARMIN_API_KEY?.trim();
	if (process.env.ENABLE_GARMIN !== "true" || !key) throw new HttpError(503);
	if (
		process.env.ENABLE_NEON_DB === "true" &&
		process.env.ALLOW_REMOTE_HEALTH !== "true"
	)
		throw new HttpError(403);
	const offset = Math.min(29, Math.max(0, Math.trunc(options.offset ?? 0)));
	const endpoints = options.endpoints?.length
		? options.endpoints
		: GARMIN_AUTO_ENDPOINTS;
	const maxDays = endpoints.length >= 6 ? 3 : 5;
	const days = Math.min(
		maxDays,
		30 - offset,
		Math.max(1, Math.trunc(options.days ?? 2)),
	);
	const now = options.now ?? new Date();
	const nowIso = now.toISOString();
	const today = localDay(now, process.env.APP_TIMEZONE || "America/Sao_Paulo");
	const dayList = Array.from({ length: days }, (_, i) =>
		shift(today, -(offset + i)),
	);
	const requestId = randomUUID();
	const batchId = `auto-${options.trigger}-${now.getTime()}-${requestId.slice(0, 8)}`;
	const digest = sha(
		canonical({ trigger: options.trigger, days: dayList, endpoints }),
	);
	const job: Job = { id: requestId, scope: "garmin", owner, batchId, digest };

	const existingFitIds = await db(owner, async (q) => {
		const [lock] = await q<{ locked: boolean }>(
			"SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS locked",
			[`${owner}garmin:batch`],
		);
		if (!lock?.locked) throw new HttpError(409);
		if (await hasCooldown(q)) throw new HttpError(429);
		const rows = await q<{ id: string }>(
			"SELECT external_id AS id FROM health.raw_records WHERE source='garmin' AND kind='activity_hr' ORDER BY created_at DESC LIMIT 300",
		);
		return new Set(rows.map((r) => r.id));
	});

	let token: string | undefined;
	let tokenStatus: number | undefined;
	let tokenRetryHeader: string | null = null;
	try {
		const exchanged = await exchangeToken(key);
		token = exchanged.token;
		tokenStatus = exchanged.status;
		tokenRetryHeader = exchanged.retryHeader ?? null;
	} catch (error) {
		logUpstreamError(requestId, error);
		await db(owner, (q) =>
			finish(q, job, 0, 0, undefined, "upstream", retryTime()),
		);
		return {
			status: 502,
			accepted: 0,
			duplicates: 0,
			empty: 0,
			failed: dayList.length * endpoints.length,
			fitSynced: 0,
			days: dayList.length,
			endpoints: endpoints.length,
		};
	}

	if (!token) {
		const code = tokenStatus === 429 ? "rate_limit" : "upstream";
		console.error("garmin_upstream_failed", {
			requestId,
			stage: "token",
			upstreamStatus: tokenStatus,
		});
		await db(owner, (q) =>
			finish(q, job, 0, 0, undefined, code, retryTime(tokenRetryHeader)),
		);
		return {
			status: code === "rate_limit" ? 429 : 502,
			accepted: 0,
			duplicates: 0,
			empty: 0,
			failed: dayList.length * endpoints.length,
			fitSynced: 0,
			days: dayList.length,
			endpoints: endpoints.length,
		};
	}

	const collected: CollectedItem[] = [];
	const collectedFits: CollectedFit[] = [];
	let emptyCount = 0;
	let failedCount = 0;
	let rateLimited = false;
	let retryHeader: string | null = null;

	outer: for (const day of dayList) {
		for (const endpoint of endpoints) {
			try {
				const { fields, response } = await fetchEndpoint(day, endpoint, token);
				if (response.status === 429) {
					rateLimited = true;
					retryHeader = response.retryHeader ?? null;
					console.error("garmin_upstream_failed", {
						requestId,
						stage: "endpoint",
						endpoint,
						upstreamStatus: 429,
					});
					break outer;
				}
				if (response.empty) {
					emptyCount++;
					continue;
				}
				if (response.data === undefined) {
					failedCount++;
					console.error("garmin_upstream_failed", {
						requestId,
						stage: "endpoint",
						endpoint,
						upstreamStatus: response.status,
					});
					continue;
				}
				const validated = validateGarminPayload(
					endpoint,
					fields,
					response.data,
				);
				if (!validated.ok) {
					failedCount++;
					console.error("garmin_invalid_response", {
						requestId,
						endpoint,
						reason: validated.reason,
					});
					continue;
				}
				collected.push({
					day,
					endpoint,
					data: response.data,
					sleepData: validated.sleepData,
					restingHeartRate: validated.restingHeartRate,
				});
			} catch (error) {
				failedCount++;
				logUpstreamError(requestId, error);
			}
		}
	}

	if (!rateLimited) {
		const fitCandidates: { day: string; activityId: number }[] = [];
		const seenCandidates = new Set<number>();
		for (const item of collected) {
			if (item.endpoint !== "activities") continue;
			const list = Array.isArray(item.data) ? item.data : [item.data];
			for (const rec of list) {
				if (!rec || typeof rec !== "object") continue;
				const activityId = (rec as { activityId?: unknown }).activityId;
				if (
					typeof activityId !== "number" ||
					!Number.isSafeInteger(activityId) ||
					activityId <= 0 ||
					seenCandidates.has(activityId) ||
					existingFitIds.has(String(activityId))
				)
					continue;
				seenCandidates.add(activityId);
				fitCandidates.push({ day: item.day, activityId });
			}
		}
		const maxFits = Math.max(
			0,
			Math.min(3, 40 - (1 + dayList.length * endpoints.length)),
		);
		for (const candidate of fitCandidates.slice(0, maxFits)) {
			try {
				const file = await fetchActivityFile(candidate.activityId, token);
				if (file.status === 429) {
					rateLimited = true;
					retryHeader = file.retryHeader;
					console.error("garmin_upstream_failed", {
						requestId,
						stage: "activity_file",
						upstreamStatus: 429,
					});
					break;
				}
				if (!file.bytes) continue;
				const decoded = await decodeFitHeartRate(file.bytes);
				if (decoded) {
					collectedFits.push({
						day: candidate.day,
						activityId: candidate.activityId,
						...decoded,
					});
				}
			} catch (error) {
				logUpstreamError(requestId, error);
			}
		}
	}

	return db(owner, async (q) => {
		const [lock] = await q<{ locked: boolean }>(
			"SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS locked",
			[`${owner}garmin`],
		);
		if (!lock?.locked) throw new HttpError(409);

		let accepted = 0;
		let duplicates = 0;
		let fitSynced = 0;
		for (const item of collected) {
			const stored = await storeGarminRecord(
				q,
				job,
				item.endpoint,
				item.day,
				today,
				nowIso,
				item.data,
				item.sleepData,
				item.restingHeartRate,
			);
			if (stored) accepted++;
			else duplicates++;
		}
		for (const fit of collectedFits) {
			const id = await raw(
				q,
				job,
				"garmin",
				"activity_hr",
				String(fit.activityId),
				fit,
			);
			if (id) {
				accepted++;
				fitSynced++;
			} else {
				duplicates++;
			}
		}

		const allFailed =
			!rateLimited &&
			failedCount > 0 &&
			accepted === 0 &&
			duplicates === 0 &&
			emptyCount === 0;
		if (rateLimited) {
			await finish(
				q,
				job,
				accepted,
				duplicates,
				today,
				"rate_limit",
				retryTime(retryHeader),
			);
			return {
				status: 429,
				accepted,
				duplicates,
				empty: emptyCount,
				failed: failedCount,
				fitSynced,
				days: dayList.length,
				endpoints: endpoints.length,
			};
		}
		if (allFailed) {
			await finish(q, job, 0, 0, undefined, "upstream", retryTime());
			return {
				status: 502,
				accepted: 0,
				duplicates: 0,
				empty: 0,
				failed: failedCount,
				fitSynced: 0,
				days: dayList.length,
				endpoints: endpoints.length,
			};
		}
		await finish(q, job, accepted, duplicates, today);
		return {
			status: 200,
			accepted,
			duplicates,
			empty: emptyCount,
			failed: failedCount,
			fitSynced,
			days: dayList.length,
			endpoints: endpoints.length,
		};
	});
}
