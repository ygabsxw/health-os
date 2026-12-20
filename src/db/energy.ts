import { shift } from "../engines/contracts.ts";
import {
	type EnergyEvent,
	type EnergyInput,
	type EnergyReport,
	type EnergySource,
	energyDay,
	energyModel,
	signalSpans,
} from "../engines/energy.ts";
import { sha } from "../server/security.ts";
import { energyTelemetry, type GarminRaw } from "../validation/energy.ts";
import { journal } from "./checkins.ts";
import type { Query } from "./connection.ts";
import { journalSignals } from "./journal.ts";
import { compute } from "./lab.ts";
import { canonical, garminDaily, maxGarminHr } from "./records.ts";
import { modelSettings, profile } from "./settings.ts";
import { sleepEdits } from "./sleep.ts";
import { trainingLibrary } from "./training.ts";

async function preference(q: Query): Promise<EnergySource> {
	const [row] = await q<{ source: EnergySource }>(
		"SELECT source FROM health.energy_selections ORDER BY created_at DESC,id DESC LIMIT 1",
	);
	return row?.source ?? "health";
}
export async function chooseEnergy(
	q: Query,
	owner: string,
	source: EnergySource,
) {
	await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
		`${owner}:energy`,
	]);
	if ((await preference(q)) !== source)
		await q(
			"INSERT INTO health.energy_selections(owner_id,source,version) VALUES($1,$2,$3)",
			[owner, source, energyModel.version],
		);
	return { source };
}

type Window = { day: string; begin: string; finish: string };
export async function energyReport(
	q: Query,
	owner: string,
	day: string,
	days: number,
	today: string,
	timezone: string,
	asOf: string,
	writable: boolean,
	precomputed?: {
		computed?: Awaited<ReturnType<typeof compute>>;
		training?: Awaited<ReturnType<typeof trainingLibrary>>;
		maxHr?: number | null;
	},
): Promise<EnergyReport> {
	const from = shift(day, 1 - days),
		before = shift(from, -1),
		after = shift(day, 1);
	const now = Date.parse(asOf);
	const windows = await q<Window>(
		`SELECT d::date::text AS day,(d AT TIME ZONE $3)::text AS begin,
 ((d+interval '1 day') AT TIME ZONE $3)::text AS finish
 FROM generate_series($1::date::timestamp,$2::date::timestamp,interval '1 day') d ORDER BY d`,
		[from, day, timezone],
	);
	const records = await q<GarminRaw>(
		`SELECT DISTINCT ON(kind,external_id) id,kind,external_id AS day,payload,created_at::text AS created
 FROM health.raw_records WHERE source='garmin' AND kind IN ('summary','heart','battery','sleep','activities','hrv')
 AND external_id BETWEEN $1 AND $2 AND created_at<=$3::timestamptz ORDER BY kind,external_id,revision DESC`,
		[before, after, asOf],
	);
	const apples = await q<{ day: string; at: string; value: number }>(
		`SELECT ((s.observed_at AT TIME ZONE $3)::date)::text AS day,
 min(s.observed_at)::text AS at,avg(s.value) AS value
 FROM health.samples s JOIN health.raw_records r ON r.owner_id=s.owner_id AND r.id=s.raw_id
 WHERE s.metric='heartRate' AND s.quality='reported' AND r.source LIKE 'apple:%'
 AND s.observed_at>=($1::date::timestamp AT TIME ZONE $3) AND s.observed_at<(($2::date+1)::timestamp AT TIME ZONE $3)
 AND greatest(s.ended_at,s.created_at,r.created_at)<=$4::timestamptz AND NOT EXISTS (
 SELECT 1 FROM health.raw_records n WHERE n.owner_id=r.owner_id AND n.source=r.source AND n.kind=r.kind
 AND n.external_id=r.external_id AND n.revision>r.revision AND n.created_at<=$4::timestamptz)
 GROUP BY 1,date_trunc('minute',s.observed_at) ORDER BY 2`,
		[from, day, timezone, asOf],
	);
	const appleByDay = Map.groupBy(apples, (r) => r.day);
	const rawByDay = Map.groupBy(records, (r) => r.day);
	const sleep = await sleepEdits(q, from, after, asOf);
	const workouts = precomputed?.training ?? (await trainingLibrary(q, true));
	const events: EnergyEvent[] = [];
	for (const item of workouts.items) {
		const start = Date.parse(item.startedAt);
		events.push({
			kind: "activity",
			source: "Treino manual",
			start,
			end: start + item.minutes * 60000,
			rpe: item.rpe,
		});
	}
	for (const item of workouts.imports) {
		if (
			item.start &&
			item.source === "apple" &&
			!workouts.links[`apple:${item.key}`]
		) {
			const start = Date.parse(item.start);
			events.push({
				kind: "activity",
				source: "Apple Saúde",
				start,
				end: start + item.seconds * 1000,
				bpm: item.avgHr,
			});
		}
	}
	const telemetry = new Map<string, ReturnType<typeof energyTelemetry>>();
	for (let d = before; d <= after; d = shift(d, 1)) {
		const data = energyTelemetry(rawByDay.get(d) ?? []);
		const sessions = sleep.get(d)?.sessions ?? [];
		const override = sessions.some((s) => !s.nap);
		events.push(
			...data.events.filter((e) => !(override && e.kind === "sleep")),
		);
		for (const session of sessions) {
			const start = Date.parse(session.start),
				end = Date.parse(session.wake);
			events.push({
				start,
				end,
				kind: session.nap ? "nap" : "sleep",
				source: "Sono manual",
				efficiency: 1 - (session.awake * 60000) / (end - start),
			});
		}
		telemetry.set(d, data);
	}
	const userProfile = await profile(q);
	const maxHr = precomputed?.maxHr ?? userProfile.goals.maxHr;
	const configured = Number(process.env.USER_MAX_HR);
	const preferred = await preference(q);
	const checkins = await journalSignals(q, from, day, asOf);
	const legacy = await journal(q, from, day, asOf, timezone);
	const recovery = new Map<string, number | null>();
	// Use only physiological Recovery A. A perceived check-in never determines its own comparison.
	if (
		windows.some(
			(w) =>
				!telemetry.get(w.day)?.battery.length && telemetry.get(w.day)?.morning,
		)
	) {
		const computed =
			precomputed?.computed ??
			(await compute(
				q,
				owner,
				from,
				day,
				asOf,
				timezone,
				modelSettings(
					userProfile.goals,
					await garminDaily(q, from, day, asOf),
					await maxGarminHr(q, asOf),
				),
				true,
				true,
			));
		for (const row of computed.results)
			recovery.set(row.day, row.recovery.A.value);
	}
	const history: EnergyReport["history"] = [];
	let report: EnergyReport | undefined;
	const config = { ...energyModel, timezone };
	const runs = [];
	for (const w of windows) {
		const start = Date.parse(w.begin),
			end = Date.parse(w.finish);
		const raw = telemetry.get(w.day);
		if (!raw) continue;
		const relevant = events.filter(
			(e) => e.end > start && e.start < end && e.end <= now,
		);
		const wake =
			relevant.find((e) => e.kind === "sleep" && e.end < end)?.end ??
			raw.morning;
		const value = recovery.get(w.day);
		const onDay = (r: { at: number }) =>
			r.at >= start && r.at < end && r.at <= now;
		const input: EnergyInput = {
			start,
			end,
			asOf: now,
			battery: raw.battery.filter(onDay),
			charged: raw.charged,
			drained: raw.drained,
			recovery:
				wake && wake >= start && wake < start + 12 * 3600000 && value != null
					? { at: wake, value }
					: null,
			events: [
				...relevant,
				...signalSpans(raw.heart.filter(onDay), "Garmin", "bpm", start),
				...signalSpans(raw.stress.filter(onDay), "Garmin", "stress", start),
				...signalSpans(
					(appleByDay.get(w.day) ?? [])
						.map((r) => ({ at: Date.parse(r.at), value: r.value }))
						.filter(onDay),
					"Apple Saúde",
					"bpm",
					start,
				),
			],
			checkins: [
				...checkins.flatMap((c) =>
					c.day === w.day && c.energy !== undefined
						? [{ id: c.id, at: Date.parse(c.at), value: c.energy }]
						: [],
				),
				...(legacy ?? [])
					.filter((c) => c.day === w.day)
					.map((c) => ({
						id: c.id,
						at: Date.parse(c.updated),
						value: c.energy,
					})),
			]
				.filter(onDay)
				.sort((a, b) => a.at - b.at),
			resting: raw.resting,
			maxHr: configured >= 120 && configured <= 230 ? configured : maxHr,
		};
		const result = energyDay(input);
		history.push({
			day: w.day,
			health: result.health.current,
			garmin: result.garmin.current,
		});
		if (writable && result.health.current !== null) {
			// Keep references to immutable source rows instead of copying Garmin telemetry into every revision.
			const inputs = {
				raw: (rawByDay.get(w.day) ?? []).map((r) => r.id),
				start,
				end,
				events: input.events,
				checkins: input.checkins,
				recovery: input.recovery,
				maxHr: input.maxHr,
				resting: input.resting,
			};
			const digest = sha(canonical({ config, inputs }));
			runs.push({
				day: w.day,
				digest,
				inputs,
				results: {
					seed: result.seed,
					points: result.health.points,
					charged: result.health.charged,
					drained: result.health.drained,
				},
			});
		}
		if (w.day === day) {
			const other = preferred === "health" ? "garmin" : "health";
			const primary =
				result[preferred].current === null && result[other].current !== null
					? other
					: preferred;
			report = {
				day,
				today,
				timezone,
				asOf,
				writable,
				preference: preferred,
				primary,
				history,
				checkins: input.checkins,
				start: new Date(start).toISOString(),
				end: new Date(end).toISOString(),
				maxHr: input.maxHr,
				resting: input.resting,
				...result,
			};
		}
	}
	if (!report) throw Error("missing_window");
	if (runs.length)
		await q(
			`INSERT INTO health.energy_runs(owner_id,local_day,as_of,version,digest,config,inputs,results)
 SELECT $1,day,$2,$3,digest,$4,inputs,results FROM jsonb_to_recordset($5::jsonb) AS batch(day date,digest text,inputs jsonb,results jsonb) ON CONFLICT DO NOTHING`,
			[
				owner,
				asOf,
				energyModel.version,
				JSON.stringify(config),
				JSON.stringify(runs),
			],
		);
	return report;
}
