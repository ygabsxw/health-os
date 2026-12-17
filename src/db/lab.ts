import {
	type Day,
	initial,
	rules,
	type Selection,
	type Settings,
	selectionSchema,
	version,
} from "../engines/contracts.ts";
import { backfill, median, type Snapshot } from "../engines/daily.ts";
import { sha } from "../server/security.ts";
import { journal } from "./checkins.ts";
import type { Query } from "./connection.ts";
import { canonical } from "./records.ts";

export async function selection(q: Query) {
	const [schema] = await q(
		"SELECT to_regclass('health.model_selections') IS NOT NULL AS ready",
	);
	if (!schema?.ready) return { ready: false, models: initial };
	const [row] = await q(
		"SELECT recovery,load,sleep FROM health.model_selections WHERE version=$1 ORDER BY created_at DESC,id DESC LIMIT 1",
		[version],
	);
	return { ready: true, models: row ? selectionSchema.parse(row) : initial };
}
export async function choose(q: Query, owner: string, s: Selection) {
	await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
		`${owner}lab`,
	]);
	const current = await selection(q);
	if (!current.ready) throw Error("migration");
	if (canonical(current.models) !== canonical(s))
		await q(
			"INSERT INTO health.model_selections(owner_id,version,recovery,load,sleep) VALUES($1,$2,$3,$4,$5)",
			[owner, version, s.recovery, s.load, s.sleep],
		);
	return s;
}

type Reading = {
	day: string;
	metric: string;
	value: number;
	source: string;
	id: string;
	at: string;
};
type Window = { day: string; cutoff: string; readings: Reading[] | null };
function normalize(rows: Reading[]) {
	const groups = Map.groupBy(rows, (r) => r.day);
	const snapshots: Snapshot[] = [];
	for (const [day, group] of groups) {
		const input: Day = { day };
		const sleepKeys = {
			sleepTimeSeconds: "sleep",
			deepSleepSeconds: "deep",
			lightSleepSeconds: "light",
			remSleepSeconds: "rem",
			awakeSleepSeconds: "awake",
		} as const;
		for (const r of group) {
			if (r.source === "garmin" && Object.hasOwn(sleepKeys, r.metric))
				input[sleepKeys[r.metric as keyof typeof sleepKeys]] = r.value / 60;
		}
		const rest = group.filter((r) => r.metric === "restingHeartRate");
		if (new Set(rest.map((r) => r.source)).size === 1)
			input.rhr = median(rest.map((r) => r.value)) ?? undefined;
		snapshots.push({
			input,
			availableAt: group
				.map((r) => r.at)
				.sort()
				.at(-1) as string,
			source: group
				.map((r) => r.id)
				.sort()
				.join(","),
		});
	}
	return snapshots;
}

// Use local midnight as an exclusive boundary, including across DST changes.
// A newer revision supersedes the old one even if it changed the day or dropped a field.
const windows = `WITH cuts AS (
 SELECT d::date AS day, ((d+interval '1 day') AT TIME ZONE $3) AS boundary
 FROM generate_series($1::date::timestamp,$2::date::timestamp,interval '1 day') d
), readings AS (
 SELECT raw_id,owner_id,local_day,metric,value,created_at AS at FROM health.daily_metrics
 WHERE local_day BETWEEN $1::date-30 AND $2::date AND unit='s'
 UNION ALL
 SELECT raw_id,owner_id,local_day,metric,value,greatest(created_at,ended_at) FROM health.samples
 WHERE local_day BETWEEN $1::date-30 AND $2::date AND metric='restingHeartRate' AND unit='count/min' AND quality='reported'
), visible AS (
 SELECT c.day AS target,m.local_day,m.metric,m.value,r.source,r.id,greatest(m.at,r.created_at) AS at
 FROM cuts c JOIN readings m ON m.local_day BETWEEN c.day-30 AND c.day
 JOIN health.raw_records r ON r.owner_id=m.owner_id AND r.id=m.raw_id
 WHERE greatest(m.at,r.created_at)<c.boundary AND greatest(m.at,r.created_at)<=$4::timestamptz
 AND NOT EXISTS (SELECT 1 FROM health.raw_records n WHERE n.owner_id=r.owner_id AND n.source=r.source
 AND n.kind=r.kind AND n.external_id=r.external_id AND n.revision>r.revision AND n.created_at<c.boundary AND n.created_at<=$4::timestamptz)
)
SELECT c.day::text, least(c.boundary-interval '1 microsecond',$4::timestamptz)::text AS cutoff,
 jsonb_agg(jsonb_build_object('day',v.local_day,'metric',v.metric,'value',v.value,'id',v.id,'source',v.source,
 'at',to_char(v.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY v.id,v.metric) FILTER(WHERE v.id IS NOT NULL) AS readings
FROM cuts c LEFT JOIN visible v ON v.target=c.day GROUP BY c.day,c.boundary ORDER BY c.day`;

const retroactiveWindows = `WITH cuts AS (
 SELECT d::date AS day, ((d+interval '1 day') AT TIME ZONE $3) AS boundary
 FROM generate_series($1::date::timestamp,$2::date::timestamp,interval '1 day') d
), readings AS (
 SELECT raw_id,owner_id,local_day,metric,value,created_at AS at FROM health.daily_metrics
 WHERE local_day BETWEEN $1::date-30 AND $2::date AND unit='s'
 UNION ALL
 SELECT raw_id,owner_id,local_day,metric,value,greatest(created_at,ended_at) FROM health.samples
 WHERE local_day BETWEEN $1::date-30 AND $2::date AND metric='restingHeartRate' AND unit='count/min' AND quality='reported'
), visible AS (
 SELECT c.day AS target,m.local_day,m.metric,m.value,r.source,r.id,
  least(greatest(m.at,r.created_at),((m.local_day+interval '1 day') AT TIME ZONE $3)-interval '1 second',$4::timestamptz) AS at
 FROM cuts c JOIN readings m ON m.local_day BETWEEN c.day-30 AND c.day
 JOIN health.raw_records r ON r.owner_id=m.owner_id AND r.id=m.raw_id
 WHERE greatest(m.at,r.created_at)<=$4::timestamptz
 AND NOT EXISTS (SELECT 1 FROM health.raw_records n WHERE n.owner_id=r.owner_id AND n.source=r.source
 AND n.kind=r.kind AND n.external_id=r.external_id AND n.revision>r.revision AND n.created_at<=$4::timestamptz)
)
SELECT c.day::text, least(c.boundary-interval '1 microsecond',$4::timestamptz)::text AS cutoff,
 jsonb_agg(jsonb_build_object('day',v.local_day,'metric',v.metric,'value',v.value,'id',v.id,'source',v.source,
 'at',to_char(v.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY v.id,v.metric) FILTER(WHERE v.id IS NOT NULL) AS readings
FROM cuts c LEFT JOIN visible v ON v.target=c.day GROUP BY c.day,c.boundary ORDER BY c.day`;

export async function compute(
	q: Query,
	owner: string,
	from: string,
	to: string,
	asOf: string,
	timezone: string,
	settings: Settings,
	dryRun: boolean,
	retroactive = false,
) {
	if (!dryRun && retroactive) throw Error("invalid_mode");
	const config = { timezone, settings, rules };
	const hash = sha(canonical(config));
	const days = await q<Window>(retroactive ? retroactiveWindows : windows, [
		from,
		to,
		timezone,
		asOf,
	]);
	const checkins = await journal(q, from, to, asOf, timezone);
	const results = [];
	let inserted = 0;
	for (const row of days) {
		const snapshots = normalize(row.readings ?? []);
		const checkin = checkins?.find((item) => item.day === row.day);
		if (checkin) {
			const current = snapshots.find((s) => s.input.day === row.day);
			const at = new Date(checkin.updated).toISOString();
			snapshots.push({
				input: {
					...current?.input,
					day: row.day,
					energy: checkin.energy,
					fatigue: checkin.fatigue,
				},
				availableAt:
					current && current.availableAt > at ? current.availableAt : at,
				source: [current?.source, checkin.id].filter(Boolean).join(","),
			});
		}
		const [run] = backfill(
			snapshots,
			row.day,
			row.day,
			asOf,
			timezone,
			settings,
		);
		if (!run) throw Error("missing");
		const { inputs, ...metrics } = run;
		if (!dryRun) {
			const ids = await q(
				`INSERT INTO health.algorithm_runs(owner_id,local_day,as_of,version,config_hash,input_hash,config,inputs,results)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING id`,
				[
					owner,
					row.day,
					row.cutoff,
					version,
					hash,
					sha(canonical(inputs)),
					canonical(config),
					canonical(inputs),
					canonical(metrics),
				],
			);
			inserted += ids.length;
		}
		results.push(metrics);
	}
	return { results, inserted, configHash: hash, checkins };
}
export async function history(
	q: Query,
	from: string,
	to: string,
	metric: "load" | "sleep" | "recovery" | undefined,
	requested?: string,
) {
	return q(
		`SELECT id,local_day::text AS day,version,as_of AS "asOf",created_at AS "createdAt",config_hash AS "configHash",
 CASE WHEN $3::text IS NULL THEN results ELSE results->$3::text END AS results
 FROM health.algorithm_runs WHERE local_day BETWEEN $1 AND $2 AND ($4::text IS NULL OR version=$4)
 ORDER BY local_day DESC, created_at DESC LIMIT 500`,
		[from, to, metric ?? null, requested ?? null],
	);
}
