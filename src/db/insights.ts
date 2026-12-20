import { defaults, localDay, type Selection } from "../engines/contracts.ts";
import { sumPortions } from "../engines/nutrition.ts";
import { HttpError } from "../server/security.ts";
import type {
	DiaryEntry,
	DiaryInput,
	ReportDay,
} from "../validation/insights.ts";
import type { MealRecord } from "../validation/nutrition.ts";
import type { Workout } from "../validation/workouts.ts";
import type { Query } from "./connection.ts";
import { compute, selection } from "./lab.ts";
import { canonical } from "./records.ts";

type Row<T> = { day: string; body: T; revision: number };
type DiaryBody = Omit<DiaryEntry, "day" | "revision">;
export async function saveDiary(q: Query, owner: string, input: DiaryInput) {
	const { day, previous, ...body } = input;
	const encoded = canonical(body);
	await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
		`${owner}:diary:${day}`,
	]);
	const [prior] = await q<Row<DiaryBody>>(
		"SELECT body,revision FROM health.diary_entries WHERE day=$1 ORDER BY revision DESC LIMIT 1",
		[day],
	);
	if (prior && canonical(prior.body) === encoded)
		return { ...body, day, revision: prior.revision };
	if ((prior?.revision ?? 0) !== previous) throw new HttpError(409);
	const revision = previous + 1;
	await q(
		"INSERT INTO health.diary_entries(owner_id,day,revision,body) VALUES($1,$2,$3,$4)",
		[owner, day, revision, encoded],
	);
	return { ...body, day, revision };
}

export async function reportDays(
	q: Query,
	owner: string,
	from: string,
	to: string,
	now: Date,
	zone: string,
	precomputed?: {
		computed?: Awaited<ReturnType<typeof compute>>;
		models?: Selection;
	},
) {
	const [schema] =
		await q(`SELECT to_regclass('health.diary_entries') IS NOT NULL AS diary,
  to_regclass('health.nutrition_history') IS NOT NULL AS nutrition,
  to_regclass('health.workouts') IS NOT NULL AS workouts,
  to_regclass('health.body_measurements') IS NOT NULL AS measurements,
  to_regclass('health.body_measurement_tombstones') IS NOT NULL AS measurement_tombstones,
 to_regclass('health.energy_runs') IS NOT NULL AS energy,
 to_regclass('health.journal_revisions') IS NOT NULL AS journal,
 to_regclass('health.training_history') IS NOT NULL AS training`);
	const diary = !!schema?.diary;
	const entries = diary
		? await q<Row<DiaryBody>>(
				`SELECT DISTINCT ON(day) day::text AS day,body,revision
  FROM health.diary_entries WHERE day BETWEEN $1 AND $2 ORDER BY day,revision DESC`,
				[from, to],
			)
		: [];
	const meals = schema?.nutrition
		? await q<{
				kind: string;
				day: string;
				body: { items?: MealRecord["items"]; amount?: number };
			}>(
				`
 SELECT n.kind,n.day::text AS day,n.body FROM health.nutrition_history n
 WHERE NOT (n.body ? 'removed') AND n.kind IN ('meal','water','creatine') AND n.day BETWEEN $1 AND $2
 AND NOT EXISTS(SELECT 1 FROM health.nutrition_history newer
 WHERE newer.owner_id=n.owner_id AND newer.kind=n.kind AND newer.id=n.id AND newer.revision>n.revision)`,
				[from, to],
			)
		: [];
	const edited = schema?.training
		? `LEFT JOIN LATERAL (SELECT body FROM health.training_history
 WHERE owner_id=w.owner_id AND category='edit' AND entity=w.id::text ORDER BY id DESC LIMIT 1) e ON true`
		: "";
	const deletedFilter = schema?.training
		? `AND NOT EXISTS (SELECT 1 FROM health.training_history d WHERE d.owner_id=w.owner_id AND d.category='delete' AND d.entity=w.id::text AND coalesce((d.body->>'deleted')::boolean,false))`
		: "";
	const details = schema?.training ? "coalesce(e.body,w.details)" : "w.details";
	const workouts = schema?.workouts
		? await q<{ body: Workout }>(
				`
 SELECT body FROM (SELECT ${details} AS body FROM health.workouts w ${edited} WHERE true ${deletedFilter}) sessions
 WHERE ((body->>'startedAt')::timestamptz AT TIME ZONE $3)::date BETWEEN $1 AND $2
 AND (body->>'startedAt')::timestamptz + (body->>'minutes')::int * interval '1 min' <= $4`,
				[from, to, zone, now],
			)
		: [];
	const best = new Map<string, number>();
	if (workouts.some((w) => w.body.kind === "strength")) {
		const prior = await q<{ exercise: string; kg: number }>(
			`SELECT item->>'exercise' AS exercise,max((item->>'kg')::float) AS kg
 FROM (SELECT ${details} AS body FROM health.workouts w ${edited}) sessions
 CROSS JOIN LATERAL jsonb_array_elements(body->'sets') AS item
 WHERE body->>'kind'='strength' AND ((body->>'startedAt')::timestamptz AT TIME ZONE $2)::date < $1
 AND NOT coalesce((item->>'warmup')::boolean,false)
 GROUP BY item->>'exercise'`,
			[from, zone],
		);
		for (const row of prior) {
			const key = row.exercise.normalize("NFC").toLowerCase();
			best.set(key, Math.max(best.get(key) ?? 0, row.kg));
		}
	}
	const models = precomputed?.models ?? (await selection(q)).models;
	const { results, checkins, mornings } =
		precomputed?.computed ??
		(await compute(
			q,
			owner,
			from,
			to,
			now.toISOString(),
			zone,
			defaults,
			true,
			true,
		));
	const measurements = schema?.measurements
		? await q<{
				day: string;
				body: { weightKg?: number; waistCm?: number; bodyFatPct?: number };
			}>(
				`SELECT m.measured_at::text AS day,m.body
 FROM health.body_measurements m
 WHERE m.measured_at BETWEEN $1 AND $2
 ${schema?.measurement_tombstones ? "AND NOT EXISTS (SELECT 1 FROM health.body_measurement_tombstones t WHERE t.owner_id=m.owner_id AND t.measurement_id=m.id)" : ""}
 ORDER BY m.created_at DESC`,
				[from, to],
			)
		: [];
	const batteries = schema?.energy
		? await q<{ day: string; value: number | null }>(
				`SELECT DISTINCT ON(local_day) local_day::text AS day,(results->'points'->-1->>'value')::float AS value FROM health.energy_runs WHERE local_day BETWEEN $1 AND $2 ORDER BY local_day,as_of DESC,created_at DESC`,
				[from, to],
			)
		: [];
	const logs = schema?.journal
		? await q<{ day: string }>(
				`SELECT DISTINCT day::text AS day FROM health.journal_revisions j WHERE day BETWEEN $1 AND $2 AND NOT deleted AND body->>'kind'<>'definition' AND NOT EXISTS(SELECT 1 FROM health.journal_revisions n WHERE n.owner_id=j.owner_id AND n.id=j.id AND n.revision>j.revision)`,
				[from, to],
			)
		: [];
	const entriesByDay = new Map(
		entries.map((row) => [
			row.day,
			{ ...row.body, day: row.day, revision: row.revision },
		]),
	);
	const checkinsByDay = new Map(checkins?.map((item) => [item.day, item]));
	const mealsByDay = Map.groupBy(meals, (item) => item.day);
	const workoutsByDay = Map.groupBy(
		workouts.map((row) => row.body),
		(item) => localDay(new Date(item.startedAt), zone),
	);
	const records: ReportDay[] = results.map((result) => {
		const { day } = result;
		const entry = entriesByDay.get(day) ?? null;
		const nutrition = mealsByDay.get(day) ?? [];
		const dayMeals = nutrition.filter((item) => item.kind === "meal");
		const [calories] = sumPortions(
			dayMeals.flatMap((item) => item.body.items ?? []),
		);
		const sessions = workoutsByDay.get(day) ?? [];
		const strength = sessions.flatMap((item) =>
			item.kind === "strength" ? item.sets.filter((set) => !set.warmup) : [],
		);
		const peaks = new Map<string, { exercise: string; kg: number }>();
		for (const set of strength) {
			const key = set.exercise.normalize("NFC").toLowerCase();
			if (set.kg > (peaks.get(key)?.kg ?? 0))
				peaks.set(key, { exercise: set.exercise, kg: set.kg });
		}
		const strengthBests = Array.from(peaks, ([key, set]) => {
			const previous = best.get(key) ?? null;
			best.set(key, Math.max(previous ?? 0, set.kg));
			return { ...set, previous };
		});
		const measures = measurements.filter((m) => m.day === day);
		const checkin = mornings.get(day) ?? checkinsByDay.get(day);
		function amountOf(kind: string) {
			const amounts = nutrition.flatMap((item) =>
				item.kind === kind && item.body.amount !== undefined
					? [item.body.amount]
					: [],
			);
			return amounts.length
				? amounts.reduce((sum, amount) => sum + amount, 0)
				: null;
		}
		return {
			day,
			entry,
			sleepMinutes: result.sleep.minutes,
			strain: result.load[models.load].strain,
			volumeKg: strength.length
				? strength.reduce((v, x) => v + x.kg * x.reps, 0)
				: null,
			workingSets: strength.length || null,
			battery: batteries.find((b) => b.day === day)?.value ?? null,
			logged: !!entry || !!checkin || logs.some((l) => l.day === day),
			strengthBests,
			modalities: sessions.map((x) => x.kind),
			weightKg:
				measures.find((m) => m.body.weightKg != null)?.body.weightKg ?? null,
			waistCm:
				measures.find((m) => m.body.waistCm != null)?.body.waistCm ?? null,
			bodyFatPct:
				measures.find((m) => m.body.bodyFatPct != null)?.body.bodyFatPct ??
				null,
			energy: checkin?.energy ?? null,
			fatigue: checkin?.fatigue ?? null,
			recovery: result.recovery[models.recovery].value,
			workouts: sessions.length || entry?.rest ? sessions.length : null,
			srpe:
				sessions.length && sessions.every((item) => item.rpe !== undefined)
					? sessions.reduce(
							(sum, item) => sum + item.minutes * (item.rpe ?? 0),
							0,
						)
					: !sessions.length && entry?.rest
						? 0
						: null,
			calories: calories?.amount ?? null,
			mealCount: dayMeals.length,
			incompleteCalories: !!calories?.missing,
			waterMl: amountOf("water"),
			creatineG: amountOf("creatine"),
		};
	});
	return { ready: diary, records };
}
