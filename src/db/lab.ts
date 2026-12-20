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
function normalize(rows: Reading[], preferGarmin = false) {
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
		let garminSleep = false;
		for (const r of group) {
			if (r.source === "garmin" && Object.hasOwn(sleepKeys, r.metric)) {
				input[sleepKeys[r.metric as keyof typeof sleepKeys]] = r.value / 60;
				if (r.metric === "sleepTimeSeconds") garminSleep = true;
			}
		}
		if (preferGarmin && !garminSleep) {
			const appleSleep = group.filter((r) => r.metric === "sleepMinutes");
			if (appleSleep.length) {
				const total = appleSleep.reduce((sum, r) => sum + r.value, 0);
				if (total > 0 && total <= 1440) input.sleep = total;
			}
		}
		const rest = group.filter((r) => r.metric === "restingHeartRate");
		const restSources = new Set(rest.map((r) => r.source));
		if (restSources.size === 1) {
			input.rhr = median(rest.map((r) => r.value)) ?? undefined;
		} else if (preferGarmin && restSources.size > 1) {
			const garminRest = rest.filter((r) => r.source === "garmin");
			const chosen = garminRest.length ? garminRest : rest;
			input.rhr = median(chosen.map((r) => r.value)) ?? undefined;
		}
		if (preferGarmin) {
			const resp = group.filter((r) => r.metric === "respiration");
			if (resp.length)
				input.respiration = median(resp.map((r) => r.value)) ?? undefined;
			const temp = group.filter((r) => r.metric === "wristTemperature");
			if (temp.length)
				input.temperature = median(temp.map((r) => r.value)) ?? undefined;
		}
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

// Flat retroactive query: reads each metric once across the full range instead of a 31x cross-join.
const retroactiveReadings = `WITH readings AS (
 SELECT raw_id,owner_id,local_day,metric,value,created_at AS at FROM health.daily_metrics
 WHERE local_day BETWEEN $1::date-30 AND $2::date AND unit='s'
 UNION ALL
 SELECT raw_id,owner_id,local_day,metric,value,greatest(created_at,ended_at) FROM health.samples
 WHERE local_day BETWEEN $1::date-30 AND $2::date AND quality='reported'
  AND (
   (metric='restingHeartRate' AND unit='count/min') OR
   (metric='respiration' AND unit='count/min') OR
   (metric='wristTemperature' AND unit='degC') OR
   (metric='sleepMinutes' AND unit='min')
  )
)
SELECT m.local_day::text AS day,m.metric,m.value,r.source,r.id::text AS id,
 to_char(least(greatest(m.at,r.created_at),((m.local_day+interval '1 day') AT TIME ZONE $3)-interval '1 second',$4::timestamptz) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
FROM readings m
JOIN health.raw_records r ON r.owner_id=m.owner_id AND r.id=m.raw_id
WHERE greatest(m.at,r.created_at)<=$4::timestamptz
AND NOT EXISTS (SELECT 1 FROM health.raw_records n WHERE n.owner_id=r.owner_id AND n.source=r.source
AND n.kind=r.kind AND n.external_id=r.external_id AND n.revision>r.revision AND n.created_at<=$4::timestamptz)
ORDER BY m.local_day,r.id,m.metric`;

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
	loadModelOverride?: Selection["load"],
) {
	let selectedLoadModel: Selection["load"] = loadModelOverride ?? "edwards";
	if (retroactive && settings === defaults) {
		const [{ goals }, days, maxHr, sel] = await Promise.all([
			profile(q),
			garminDaily(q, from, to, asOf),
			maxGarminHr(q, asOf),
			loadModelOverride ? Promise.resolve(null) : selection(q),
		]);
		settings = modelSettings(goals, days, maxHr);
		if (sel) selectedLoadModel = sel.models.load;
	} else if (retroactive && !loadModelOverride) {
		selectedLoadModel = (await selection(q)).models.load;
	}
	const config = {
		timezone,
		settings,
		rules,
		retroactive,
		minimumDays: retroactive ? 3 : rules.minDays,
	};
	const hash = sha(canonical(config));
	const today = localDay(new Date(asOf), timezone);
	const results = [];
	let inserted = 0;

	if (retroactive) {
		const [readingRows, checkins, extrasByDay, edits, signals, workoutRows] =
			await Promise.all([
				q<Reading>(retroactiveReadings, [from, to, timezone, asOf]),
				journal(q, from, to, asOf, timezone),
				garminSignals(q, shift(from, -rules.baselineDays), to, asOf, timezone),
				sleepEdits(q, shift(from, -rules.baselineDays - 1), to, asOf),
				journalSignals(q, from, to, asOf),
				loadAppleAndManualSessions(
					q,
					shift(from, -rules.baselineDays),
					to,
					asOf,
					timezone,
				),
			]);
		for (const [d, extraSessions] of workoutRows) {
			const entry = extrasByDay.get(d) ?? {};
			entry.sessions = [...(entry.sessions ?? []), ...extraSessions].slice(
				0,
				50,
			);
			extrasByDay.set(d, entry);
		}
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
		const snapshotMap = new Map<string, Snapshot>();
		for (const snap of normalize(readingRows, true)) {
			snapshotMap.set(snap.input.day, snap);
		}
		const startWindow = shift(from, -rules.baselineDays);
		for (let d = startWindow; d <= to; d = shift(d, 1)) {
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
			const existing = snapshotMap.get(d);
			if (existing) {
				existing.source = [existing.source, provenance].join(",");
				if (extra.wake && extra.wake > existing.availableAt)
					existing.availableAt = extra.wake;
				existing.input = {
					...existing.input,
					...extra,
					rhr: existing.input.rhr ?? extra.rhr,
					respiration: existing.input.respiration ?? extra.respiration,
					temperature: existing.input.temperature ?? extra.temperature,
				};
			} else {
				snapshotMap.set(d, {
					input: { day: d, ...extra },
					availableAt: extra.wake ?? dayTimestamp(d, today, asOf, timezone),
					source: provenance,
				});
			}
		}
		const checkinsByDay = new Map((checkins ?? []).map((c) => [c.day, c]));
		for (let d = from; d <= to; d = shift(d, 1)) {
			const current = snapshotMap.get(d);
			const prior = extrasByDay.get(shift(d, -1));
			if (current?.input.sleep !== undefined && current.input.nap === undefined)
				current.input.nap = 0;
			if (current?.input.nap !== undefined && prior) {
				const priorLoad = load({ day: shift(d, -1), ...prior }, settings);
				current.input.priorStrain =
					priorLoad[selectedLoadModel].strain ??
					priorLoad.edwards.strain ??
					undefined;
			}
			const checkin = mornings.get(d) ?? checkinsByDay.get(d);
			if (checkin) {
				const rawAt = new Date(checkin.updated).toISOString();
				const capAt = dayTimestamp(d, today, asOf, timezone);
				const at = new Date(
					Math.min(Date.parse(rawAt), Date.parse(capAt)),
				).toISOString();
				if (current) {
					current.input = {
						...current.input,
						day: d,
						energy: checkin.energy,
						fatigue: checkin.fatigue,
					};
					if (at > current.availableAt) current.availableAt = at;
					current.source = [current.source, checkin.id]
						.filter(Boolean)
						.join(",");
				} else {
					snapshotMap.set(d, {
						input: {
							day: d,
							energy: checkin.energy,
							fatigue: checkin.fatigue,
						},
						availableAt: at,
						source: checkin.id,
					});
				}
			}
		}
		const runs = backfill(
			[...snapshotMap.values()],
			from,
			to,
			asOf,
			timezone,
			settings,
			{ provisionalMinDays: 3 },
		);
		for (const run of runs) {
			const { inputs, ...metrics } = run;
			if (!dryRun) {
				const ids = await q(
					`INSERT INTO health.algorithm_runs(owner_id,local_day,as_of,version,config_hash,input_hash,config,inputs,results)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING id`,
					[
						owner,
						run.day,
						asOf,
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

	const [days, checkins] = await Promise.all([
		q<Window>(windows, [from, to, timezone, asOf]),
		journal(q, from, to, asOf, timezone),
	]);
	const edits = new Map<string, SleepEdit>();
	const mornings = new Map<
		string,
		{
			day: string;
			energy?: number;
			fatigue?: number;
			updated: string;
			id: string;
		}
	>();
	for (const row of days) {
		const snapshots = normalize(row.readings ?? [], false);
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
	return { results, inserted, configHash: hash, checkins, edits, mornings };
}

async function loadAppleAndManualSessions(
	q: Query,
	from: string,
	to: string,
	asOf: string,
	timezone: string,
): Promise<Map<string, Session[]>> {
	const result = new Map<string, Session[]>();
	const [schema] = await q<{ workouts: boolean; history: boolean }>(
		`SELECT to_regclass('health.workouts') IS NOT NULL AS workouts,
  to_regclass('health.training_history') IS NOT NULL AS history`,
	);
	if (!schema?.workouts && !schema?.history) return result;
	const linkedIds = new Set<string>();
	const deletedWorkouts = new Set<string>();
	if (schema.history) {
		const hist = await q<{
			category: string;
			entity: string;
			body: Record<string, unknown>;
		}>(
			`SELECT DISTINCT ON (category, entity) category, entity, body
 FROM health.training_history
 WHERE category IN ('import','link','delete') AND created_at<=$1::timestamptz
 ORDER BY category, entity, id DESC`,
			[asOf],
		);
		for (const row of hist) {
			if (row.category === "link" && typeof row.body?.workoutId === "string") {
				linkedIds.add(row.entity);
			} else if (
				row.category === "delete" &&
				row.body?.kind === "workout" &&
				row.body?.deleted === true
			) {
				deletedWorkouts.add(row.entity);
			}
		}
		for (const row of hist) {
			if (row.category !== "import") continue;
			const src = row.body?.source;
			if (src !== "apple" && src !== "fit" && src !== "gpx") continue;
			if (linkedIds.has(row.entity)) continue;
			const day = typeof row.body?.day === "string" ? row.body.day : "";
			if (!day || day < from || day > to) continue;
			const durationSeconds = numInRange(row.body?.seconds, 1, 86400);
			const avgHr = numInRange(row.body?.avgHr, 1e-6, 300);
			if (!durationSeconds || !avgHr) continue;
			const list = result.get(day) ?? [];
			list.push({
				durationSeconds: Math.round(durationSeconds),
				samples: [],
				averageBpm: Math.round(avgHr * 10) / 10,
			});
			result.set(day, list);
		}
	}
	if (schema.workouts) {
		const workouts = await q<{
			id: string;
			started_at: string;
			minutes: number;
			rpe: number | null;
		}>(
			`SELECT id::text AS id, details->>'startedAt' AS started_at,
  (details->>'minutes')::int AS minutes,
  (details->>'rpe')::double precision AS rpe
 FROM health.workouts
 WHERE ((details->>'startedAt')::timestamptz AT TIME ZONE $3)::date BETWEEN $1 AND $2
  AND (details->>'startedAt')::timestamptz + (details->>'minutes')::int * interval '1 min' <= $4::timestamptz`,
			[from, to, timezone, asOf],
		);
		for (const w of workouts) {
			if (deletedWorkouts.has(w.id)) continue;
			if (w.rpe === null || !Number.isFinite(w.rpe)) continue;
			const day = localDay(new Date(w.started_at), timezone);
			if (day < from || day > to) continue;
			const list = result.get(day) ?? [];
			list.push({
				durationSeconds: Math.min(
					86400,
					Math.max(1, Math.round(w.minutes * 60)),
				),
				samples: [],
				rpe: w.rpe,
			});
			result.set(day, list);
		}
	}
	return result;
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
