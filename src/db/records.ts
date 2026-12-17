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
	let accepted = 0;
	for (const r of records) {
		const id = await raw(
			q,
			job,
			`apple:${r.source}`,
			r.metric,
			r.externalId ?? sha(canonical(r)),
			r,
		);
		if (!id) continue;
		await q(
			`INSERT INTO health.samples(owner_id,raw_id,metric,observed_at,ended_at,local_day,unit,value)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
			[
				job.owner,
				id,
				r.metric,
				r.start,
				r.end,
				r.start.slice(0, 10),
				r.unit,
				r.value,
			],
		);
		accepted++;
	}
	return accepted;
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
	const points = (v: unknown) =>
		typeof v === "number" && v >= 0 && v <= 100 ? v : null;
	return { charged: points(row?.charged), drained: points(row?.drained) };
}
