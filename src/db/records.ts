import { randomUUID } from "node:crypto";
import type { Scope } from "../server/security.ts";
import { sha } from "../server/security.ts";
import type { Sample } from "../validation/batches.ts";
import type { Query } from "./connection.ts";

export function canonical(value: unknown): string {
	return JSON.stringify(value, (_, v) =>
		v && typeof v === "object" && !Array.isArray(v)
			? Object.fromEntries(
					Object.keys(v)
						.sort()
						.map((k) => [k, v[k]]),
				)
			: v,
	);
}
export type Job = {
	owner: string;
	id: string;
	scope: Scope;
	batchId: string;
	digest: string;
};
export async function raw(
	q: Query,
	job: Job,
	source: string,
	kind: string,
	externalId: string,
	payload: unknown,
) {
	const json = canonical(payload),
		digest = sha(json);
	const id = randomUUID();
	const rows = await q(
		`INSERT INTO health.raw_records(owner_id,id,job_id,source,kind,external_id,revision,digest,payload)
 SELECT $1,$2,$3,$4,$5,$6,coalesce(max(revision),0)+1,$7,$8::jsonb
 FROM health.raw_records WHERE owner_id=$1 AND source=$4 AND kind=$5 AND external_id=$6
 ON CONFLICT(owner_id,source,kind,external_id,digest) DO NOTHING RETURNING id`,
		[job.owner, id, job.id, source, kind, externalId, digest, json],
	);
	return rows.length ? id : null;
}
export async function writeApple(q: Query, job: Job, records: Sample[]) {
	// Both the shortcut and the XML importer may write the same sample concurrently.
	await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
		`${job.owner}:apple:records`,
	]);
	const batch = records.map((payload, seq) => {
		const digest = sha(canonical(payload));
		return {
			seq,
			source: `apple:${payload.source}`,
			kind: payload.metric,
			external_id: payload.externalId ?? digest,
			digest,
			payload,
		};
	});
	const inserted = await q(
		`WITH incoming AS (
 SELECT DISTINCT ON(source,kind,external_id,digest) * FROM jsonb_to_recordset($3::jsonb)
 AS b(seq int,source text,kind text,external_id text,digest text,payload jsonb)
 ORDER BY source,kind,external_id,digest,seq
 ), fresh AS (
 SELECT b.* FROM incoming b WHERE NOT EXISTS(SELECT FROM health.raw_records r WHERE r.owner_id=$1 AND r.source=b.source AND r.kind=b.kind AND r.external_id=b.external_id AND r.digest=b.digest)
 ), saved AS (
 INSERT INTO health.raw_records(owner_id,id,job_id,source,kind,external_id,revision,digest,payload)
 SELECT $1,gen_random_uuid(),$2,b.source,b.kind,b.external_id,
 coalesce((SELECT max(r.revision) FROM health.raw_records r WHERE r.owner_id=$1 AND r.source=b.source AND r.kind=b.kind AND r.external_id=b.external_id),0)
 + row_number() OVER(PARTITION BY b.source,b.kind,b.external_id ORDER BY b.seq), b.digest,b.payload FROM fresh b
 RETURNING owner_id,id,kind,payload
 )
 INSERT INTO health.samples(owner_id,raw_id,metric,observed_at,ended_at,local_day,unit,value)
 SELECT owner_id,id,kind,(payload->>'start')::timestamptz,(payload->>'end')::timestamptz,left(payload->>'start',10)::date,payload->>'unit',(payload->>'value')::float FROM saved RETURNING raw_id`,
		[job.owner, job.id, JSON.stringify(batch)],
	);
	return inserted.length;
}
export async function finish(
	q: Query,
	j: Job,
	accepted: number,
	duplicates: number,
	day?: string,
	error?: string,
	retryAt?: Date,
) {
	await q(
		`INSERT INTO health.sync_jobs(owner_id,id,provider,batch_id,digest,state,accepted,duplicates,cursor_day,error_code,retry_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
		[
			j.owner,
			j.id,
			j.scope,
			j.batchId,
			j.digest,
			error ? "failed" : "done",
			accepted,
			duplicates,
			day ?? null,
			error ?? null,
			retryAt ?? null,
		],
	);
}
export type Status = {
	provider: Scope;
	state: "done" | "failed";
	accepted: number;
	duplicates: number;
	updated: string;
	error: string | null;
	retryAt: string | null;
};
export function status(q: Query) {
	return q<Status>(`SELECT DISTINCT ON (provider) provider,state,accepted,duplicates,
 created_at::text AS updated,error_code AS error,retry_at::text AS "retryAt"
 FROM health.sync_jobs ORDER BY provider,created_at DESC`);
}

const bounded = (v: unknown, min: number, max: number) =>
	typeof v === "number" && Number.isFinite(v) && v >= min && v <= max
		? v
		: null;

const asRecord = (v: unknown): Record<string, unknown> | null =>
	v && typeof v === "object" && !Array.isArray(v)
		? (v as Record<string, unknown>)
		: null;

function cleanLabel(v: unknown) {
	if (typeof v !== "string") return "";
	return v
		.replace(/\p{C}+/gu, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 80);
}

export function garminActivityLabel(record: Record<string, unknown>) {
	const name = cleanLabel(record.activityName);
	if (name) return name;
	const kind = asRecord(record.activityType);
	const rawType =
		typeof kind?.typeKey === "string" ? kind.typeKey.replaceAll("_", " ") : "";
	return cleanLabel(rawType) || "Atividade Garmin";
}

export type GarminActivitySummary = {
	id: string;
	name: string;
	durationSec: number;
	distanceM: number | null;
	avgHr: number | null;
	calories: number | null;
};

export type GarminDaySummary = {
	restingHeartRate: number | null;
	hrvAvg: number | null;
	hrvHigh: number | null;
	stressAvg: number | null;
	spo2Avg: number | null;
	respirationAvg: number | null;
	vo2Max: number | null;
	steps: number | null;
	activeCalories: number | null;
	batteryCharged: number | null;
	batteryDrained: number | null;
	fitActivities: number;
	activities: GarminActivitySummary[];
};

export async function garminDaily(
	q: Query,
	from: string,
	to: string,
	asOf: string,
): Promise<Map<string, GarminDaySummary>> {
	const [rows, fitRows] = await Promise.all([
		q<{ kind: string; day: string; payload: unknown }>(
			`SELECT DISTINCT ON (kind, external_id) kind, external_id AS day, payload
 FROM health.raw_records
 WHERE source='garmin'
  AND kind IN ('sleep','summary','battery','hrv','activities','oxygen','vo2')
  AND external_id BETWEEN $1 AND $2
  AND created_at<=$3::timestamptz
 ORDER BY kind, external_id, revision DESC`,
			[from, to, asOf],
		),
		q<{ day: string }>(
			`SELECT DISTINCT ON (external_id) payload->>'day' AS day
 FROM health.raw_records
 WHERE source='garmin'
  AND kind='activity_hr'
  AND payload->>'day' BETWEEN $1 AND $2
  AND created_at<=$3::timestamptz
 ORDER BY external_id, revision DESC`,
			[from, to, asOf],
		),
	]);
	const byDay = new Map<string, GarminDaySummary>();
	const ensure = (day: string): GarminDaySummary => {
		let item = byDay.get(day);
		if (!item) {
			item = {
				restingHeartRate: null,
				hrvAvg: null,
				hrvHigh: null,
				stressAvg: null,
				spo2Avg: null,
				respirationAvg: null,
				vo2Max: null,
				steps: null,
				activeCalories: null,
				batteryCharged: null,
				batteryDrained: null,
				fitActivities: 0,
				activities: [],
			};
			byDay.set(day, item);
		}
		return item;
	};

	for (const row of rows) {
		if (row.kind === "sleep") {
			const obj = asRecord(row.payload);
			if (!obj) continue;
			const resp = bounded(obj.averageRespirationValue, 1e-6, 150);
			const spo2 = bounded(obj.averageSpO2Value, 50, 100);
			if (resp !== null || spo2 !== null) {
				const entry = ensure(row.day);
				if (resp !== null) entry.respirationAvg = resp;
				if (spo2 !== null) entry.spo2Avg = spo2;
			}
		} else if (row.kind === "oxygen") {
			const obj = asRecord(row.payload);
			if (!obj) continue;
			const spo2 = bounded(obj.averageSpO2, 50, 100);
			if (spo2 !== null) {
				const entry = ensure(row.day);
				if (entry.spo2Avg === null) entry.spo2Avg = spo2;
			}
		} else if (row.kind === "vo2") {
			const item = Array.isArray(row.payload) ? row.payload[0] : row.payload;
			const obj = asRecord(item);
			if (!obj) continue;
			const generic = asRecord(obj.generic);
			const cycling = asRecord(obj.cycling);
			const rowing = asRecord(obj.rowing);
			const vo2Max =
				bounded(generic?.vo2MaxPreciseValue, 10, 100) ??
				bounded(generic?.vo2MaxValue, 10, 100) ??
				bounded(cycling?.vo2MaxValue, 10, 100) ??
				bounded(rowing?.vo2MaxValue, 10, 100);
			if (vo2Max !== null) ensure(row.day).vo2Max = vo2Max;
		} else if (row.kind === "summary") {
			const obj = asRecord(row.payload);
			if (!obj) continue;
			const rhr = bounded(obj.restingHeartRate, 1e-6, 300);
			const stress = bounded(obj.averageStressLevel, 0, 100);
			const wakingResp = bounded(obj.avgWakingRespirationValue, 1e-6, 150);
			const steps = bounded(obj.totalSteps, 0, 200000);
			const activeCalories = bounded(obj.activeKilocalories, 0, 50000);
			if (
				rhr !== null ||
				stress !== null ||
				wakingResp !== null ||
				steps !== null ||
				activeCalories !== null
			) {
				const entry = ensure(row.day);
				if (rhr !== null) entry.restingHeartRate = rhr;
				if (stress !== null) entry.stressAvg = stress;
				if (wakingResp !== null && entry.respirationAvg === null)
					entry.respirationAvg = wakingResp;
				if (steps !== null) entry.steps = Math.round(steps);
				if (activeCalories !== null)
					entry.activeCalories = Math.round(activeCalories);
			}
		} else if (row.kind === "battery") {
			const item = Array.isArray(row.payload)
				? row.payload.length === 1
					? row.payload[0]
					: null
				: row.payload;
			const obj = asRecord(item);
			if (!obj) continue;
			const charged = bounded(obj.charged, 0, 100);
			const drained = bounded(obj.drained, 0, 100);
			if (charged !== null || drained !== null) {
				const entry = ensure(row.day);
				entry.batteryCharged = charged;
				entry.batteryDrained = drained;
			}
		} else if (row.kind === "hrv") {
			const hrvSummary = asRecord(asRecord(row.payload)?.hrvSummary);
			if (!hrvSummary) continue;
			const avg = bounded(hrvSummary.lastNightAvg, 1e-6, 1000);
			const high = bounded(hrvSummary.lastNight5MinHigh, 1e-6, 1000);
			if (avg !== null || high !== null) {
				const entry = ensure(row.day);
				entry.hrvAvg = avg;
				entry.hrvHigh = high;
			}
		} else if (row.kind === "activities") {
			const list = Array.isArray(row.payload) ? row.payload : [row.payload];
			const seen = new Set<string>();
			for (const rawItem of list) {
				const obj = asRecord(rawItem);
				if (
					!obj ||
					typeof obj.activityId !== "number" ||
					!Number.isSafeInteger(obj.activityId) ||
					obj.activityId <= 0
				)
					continue;
				const durationSec = bounded(obj.duration, 1e-6, 86400);
				if (durationSec === null) continue;
				const id = String(obj.activityId);
				if (seen.has(id)) continue;
				seen.add(id);
				ensure(row.day).activities.push({
					id,
					name: garminActivityLabel(obj),
					durationSec,
					distanceM: bounded(obj.distance, 0, 1e7),
					avgHr: bounded(obj.averageHR, 1e-6, 300),
					calories: bounded(obj.calories, 0, 50000),
				});
			}
		}
	}
	for (const fit of fitRows) {
		if (fit.day) ensure(fit.day).fitActivities++;
	}
	return byDay;
}

export async function maxGarminHr(q: Query, asOf: string) {
	const [row] = await q<{ max_hr: number | null }>(
		`SELECT max((payload->>'maxHrObserved')::double precision) AS max_hr
 FROM health.raw_records
 WHERE source='garmin' AND kind='activity_hr' AND created_at<=$1::timestamptz`,
		[asOf],
	);
	return bounded(row?.max_hr, 100, 240);
}

// Only daily deltas are confirmed. Do not infer a current level from them.
export async function battery(q: Query, day: string, asOf: string) {
	const [row] = await q(
		`WITH latest AS (
 SELECT CASE WHEN jsonb_typeof(payload)='array' THEN
 CASE WHEN jsonb_array_length(payload)=1 THEN payload->0 END
 ELSE payload END AS summary FROM health.raw_records
 WHERE source='garmin' AND kind='battery' AND external_id=$1 AND created_at<=$2::timestamptz
 ORDER BY revision DESC LIMIT 1)
 SELECT summary->'charged' AS charged,summary->'drained' AS drained FROM latest`,
		[day, asOf],
	);
	return {
		charged: bounded(row?.charged, 0, 100),
		drained: bounded(row?.drained, 0, 100),
	};
}
