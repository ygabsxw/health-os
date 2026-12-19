import {
	type Day,
	defaults,
	initial,
	localDay,
	rules,
	type Selection,
	type Session,
	type Settings,
	selectionSchema,
	shift,
	version,
} from "../engines/contracts.ts";
import { backfill, median, type Snapshot } from "../engines/daily.ts";
import { load } from "../engines/load.ts";
import { sleepSignals } from "../engines/planner.ts";
import { sha } from "../server/security.ts";
import { journal } from "./checkins.ts";
import type { Query } from "./connection.ts";
import { journalSignals } from "./journal-signals.ts";
import { canonical, garminDaily, maxGarminHr } from "./records.ts";
import { modelSettings, profile } from "./settings.ts";
import { type SleepEdit, sleepEdits } from "./sleep.ts";

export async function selection(q: Query) {
	const [schema] = await q(
		"SELECT to_regclass('health.model_selections') IS NOT NULL AS ready",
	);
	if (!schema?.ready) return { ready: false, models: initial };
	const [row] = await q(
		"SELECT recovery,load,sleep FROM health.model_selections WHERE version IN ($1,'2.0.0') ORDER BY (version=$1) DESC,created_at DESC,id DESC LIMIT 1",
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

const asObj = (v: unknown): Record<string, unknown> | null =>
	v && typeof v === "object" && !Array.isArray(v)
		? (v as Record<string, unknown>)
		: null;

const numInRange = (v: unknown, min: number, max: number) =>
	typeof v === "number" && Number.isFinite(v) && v >= min && v <= max
		? v
		: undefined;

function dayTimestamp(
	day: string,
	today: string,
	asOf: string,
	timezone: string,
) {
	if (day >= today) return asOf;
	for (const hour of [12, 18, 6, 0]) {
		const candidate = `${day}T${String(hour).padStart(2, "0")}:00:00.000Z`;
		if (localDay(new Date(candidate), timezone) === day && candidate <= asOf)
			return candidate;
	}
	return asOf;
}

async function garminSignals(
	q: Query,
	from: string,
	to: string,
	asOf: string,
	timezone: string,
): Promise<Map<string, Partial<Day>>> {
	const [rawRows, fitRows, [diarySchema]] = await Promise.all([
		q<{ kind: string; day: string; payload: unknown }>(
			`SELECT DISTINCT ON (kind, external_id) kind, external_id AS day, payload
 FROM health.raw_records
 WHERE source='garmin'
  AND kind IN ('hrv','summary','sleep','activities')
  AND external_id BETWEEN $1 AND $2
  AND created_at<=$3::timestamptz
 ORDER BY kind, external_id, revision DESC`,
			[from, to, asOf],
		),
		q<{ id: string; payload: unknown }>(
			`SELECT DISTINCT ON (external_id) external_id AS id, payload
 FROM health.raw_records
 WHERE source='garmin'
  AND kind='activity_hr'
  AND payload->>'day' BETWEEN $1 AND $2
  AND created_at<=$3::timestamptz
 ORDER BY external_id, revision DESC`,
			[from, to, asOf],
		),
		q<{ ready: boolean }>(
			"SELECT to_regclass('health.diary_entries') IS NOT NULL AS ready",
		),
	]);
	const diaryRows = diarySchema?.ready
		? await q<{ day: string; rest: boolean }>(
				`SELECT DISTINCT ON (day) day::text AS day, coalesce((body->>'rest')::boolean,false) AS rest
 FROM health.diary_entries
 WHERE day BETWEEN $1 AND $2 AND created_at<=$3::timestamptz
 ORDER BY day, revision DESC`,
				[from, to, asOf],
			)
		: [];

	const extras = new Map<string, Partial<Day>>();
	const ensure = (day: string) => {
		let entry = extras.get(day);
		if (!entry) {
			entry = {};
			extras.set(day, entry);
		}
		return entry;
	};
	const fitIds = new Set<string>();

	for (const fit of fitRows) {
		const obj = asObj(fit.payload);
		const day = typeof obj?.day === "string" ? obj.day : "";
		const durationSeconds = numInRange(obj?.durationSeconds, 1, 86400);
		if (!day || !durationSeconds || !Array.isArray(obj?.samples)) continue;
		const samples: Session["samples"] = [];
		let prev = -1;
		for (const rawSample of obj.samples) {
			const s = asObj(rawSample);
			const second = numInRange(s?.second, 0, durationSeconds);
			const bpm = numInRange(s?.bpm, 1e-6, 300);
			if (second === undefined || bpm === undefined || second <= prev) continue;
			prev = second;
			samples.push({ second, bpm });
		}
		if (samples.length < 2) continue;
		fitIds.add(fit.id);
		const entry = ensure(day);
		entry.sessions = [
			...(entry.sessions ?? []),
			{ durationSeconds, samples, activityId: fit.id },
		];
	}

	for (const row of rawRows) {
		if (row.kind === "hrv") {
			const hrv = asObj(asObj(row.payload)?.hrvSummary);
			const avg = numInRange(hrv?.lastNightAvg, 1e-6, 1000);
			if (avg !== undefined) ensure(row.day).rmssdMs = avg;
		} else if (row.kind === "sleep") {
			const obj = asObj(row.payload);
			const start = numInRange(
				obj?.sleepStartTimestampGMT,
				1,
				Date.parse(asOf),
			);
			const wake = numInRange(obj?.sleepEndTimestampGMT, 1, Date.parse(asOf));
			if (
				start &&
				wake &&
				wake > start &&
				wake - start <= 86400000 &&
				localDay(new Date(wake), timezone) === row.day
			) {
				const night = ensure(row.day);
				night.start = new Date(start).toISOString();
				night.wake = new Date(wake).toISOString();
				const minutes = (wake - start) / 60000;
				if (
					typeof obj?.sleepTimeSeconds === "number" &&
					obj.sleepTimeSeconds / 60 <= minutes
				)
					night.inBed = minutes;
			}
			const resp = numInRange(obj?.averageRespirationValue, 1e-6, 150);
			if (resp !== undefined) ensure(row.day).respiration = resp;
		} else if (row.kind === "summary") {
			const obj = asObj(row.payload);
			const rhr = numInRange(obj?.restingHeartRate, 1e-6, 300);
			const resp = numInRange(obj?.avgWakingRespirationValue, 1e-6, 150);
			if (rhr !== undefined) ensure(row.day).rhr = rhr;
			if (resp !== undefined) {
				const entry = ensure(row.day);
				if (entry.respiration === undefined) entry.respiration = resp;
			}
		} else if (row.kind === "activities") {
			const list = Array.isArray(row.payload) ? row.payload : [row.payload];
			for (const item of list) {
				const obj = asObj(item);
				const activityId = obj?.activityId;
				if (
					typeof activityId !== "number" ||
					!Number.isSafeInteger(activityId) ||
					activityId <= 0 ||
					fitIds.has(String(activityId))
				)
					continue;
				const dur = numInRange(obj?.duration, 1, 86400);
				const avgHr = numInRange(obj?.averageHR, 1e-6, 300);
				if (dur === undefined || avgHr === undefined) continue;
				const durationSeconds = Math.min(86400, Math.max(1, Math.round(dur)));
				const bpm = Math.round(avgHr * 10) / 10;
				fitIds.add(String(activityId));
				const entry = ensure(row.day);
				entry.sessions = [
					...(entry.sessions ?? []),
					{
						durationSeconds,
						samples: [],
						activityId: String(activityId),
						averageBpm: bpm,
					},
				];
			}
		}
	}

	for (const diary of diaryRows) {
		if (diary.rest) {
			const entry = ensure(diary.day);
			if (!entry.sessions?.length) entry.restDay = true;
		}
	}
	for (const entry of extras.values()) {
		if (entry.sessions && entry.sessions.length > 50)
			entry.sessions = entry.sessions.slice(0, 50);
	}
	return extras;
}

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
	if (retroactive && settings === defaults) {
		const [{ goals }, days, maxHr] = await Promise.all([
			profile(q),
			garminDaily(q, from, to, asOf),
			maxGarminHr(q, asOf),
		]);
		settings = modelSettings(goals, days, maxHr);
	}
	const config = {
		timezone,
		settings,
		rules,
		retroactive,
		minimumDays: retroactive ? 3 : rules.minDays,
	};
	const hash = sha(canonical(config));
	const [days, checkins, extrasByDay, edits, signals] = await Promise.all([
		q<Window>(retroactive ? retroactiveWindows : windows, [
			from,
			to,
			timezone,
			asOf,
		]),
		journal(q, from, to, asOf, timezone),
		retroactive
			? garminSignals(q, shift(from, -rules.baselineDays), to, asOf, timezone)
			: Promise.resolve(new Map<string, Partial<Day>>()),
		retroactive
			? sleepEdits(q, shift(from, -rules.baselineDays - 1), to, asOf)
			: Promise.resolve(new Map<string, SleepEdit>()),
		retroactive ? journalSignals(q, from, to, asOf) : Promise.resolve([]),
	]);
	const mornings = new Map(
		signals
			.filter(
				(x) =>
					x.period === "morning" &&
					x.energy !== undefined &&
					x.fatigue !== undefined,
			)
			.map((x) => [x.day, { ...x, updated: x.at }]),
	);
	for (const [d] of edits) {
		for (const day of [d, shift(d, 1)])
			extrasByDay.set(day, {
				...extrasByDay.get(day),
				...sleepSignals(day, edits),
			});
	}
	const today = localDay(new Date(asOf), timezone);
	const results = [];
	let inserted = 0;
	for (const row of days) {
		const snapshots = normalize(row.readings ?? []);
		if (retroactive) {
			for (
				let d = shift(row.day, -rules.baselineDays);
				d <= row.day;
				d = shift(d, 1)
			) {
				const extra = extrasByDay.get(d);
				if (!extra) continue;
				const manual = [edits.get(d), edits.get(shift(d, -1))].flatMap((e) =>
					e ? [`sleep:${e.day}:${e.revision}`] : [],
				);
				const provenance = [
					...(extra.sessions ||
					extra.rmssdMs != null ||
					extra.rhr != null ||
					!manual.length
						? ["garmin"]
						: []),
					...manual,
				].join(",");
				const existing = snapshots.find((s) => s.input.day === d);
				if (existing) {
					existing.source = [existing.source, provenance].join(",");
					if (extra.wake && extra.wake > existing.availableAt)
						existing.availableAt = extra.wake;
					existing.input = {
						...existing.input,
						...extra,
						rhr: existing.input.rhr ?? extra.rhr,
					};
				} else {
					snapshots.push({
						input: { day: d, ...extra },
						availableAt: extra.wake ?? dayTimestamp(d, today, asOf, timezone),
						source: provenance,
					});
				}
			}
		}
		const prior = extrasByDay.get(shift(row.day, -1));
		const currentDay = snapshots.find((s) => s.input.day === row.day);
		if (currentDay?.input.nap !== undefined && prior)
			currentDay.input.priorStrain =
				load({ day: shift(row.day, -1), ...prior }, settings).edwards.strain ??
				undefined;
		const checkin =
			mornings.get(row.day) ?? checkins?.find((item) => item.day === row.day);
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
			retroactive ? { provisionalMinDays: 3 } : undefined,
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
					retroactive ? asOf : row.cutoff,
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
	return { results, inserted, configHash: hash, checkins, edits, mornings };
}
export async function history(
	q: Query,
	from: string,
	to: string,
	metric: "load" | "sleep" | "recovery" | undefined,
	requested?: string,
) {
	return q(
		`SELECT id,local_day::text AS day,version,as_of AS "asOf",created_at AS "createdAt",config_hash AS "configHash", coalesce((config->>'retroactive')::boolean,false) AS retroactive,
 CASE WHEN $3::text IS NULL THEN results ELSE results->$3::text END AS results
 FROM health.algorithm_runs WHERE local_day BETWEEN $1 AND $2 AND ($4::text IS NULL OR version=$4)
 ORDER BY local_day DESC, created_at DESC LIMIT 500`,
		[from, to, metric ?? null, requested ?? null],
	);
}
