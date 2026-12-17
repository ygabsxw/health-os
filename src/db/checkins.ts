import { HttpError } from "../server/security.ts";
import { type Entry, questions } from "../validation/checkin.ts";
import type { Query } from "./connection.ts";

export type Checkin = Entry & { updated: string; id: string };
const columns =
	"id,local_day::text AS day, revision,energy,fatigue,stress,soreness,created_at::text AS updated";

export async function journal(
	q: Query,
	from: string,
	to: string,
	asOf: string,
	zone: string,
) {
	const [schema] = await q(
		"SELECT to_regclass('health.checkins') IS NOT NULL AS ready",
	);
	if (!schema?.ready) return null;
	return q<Checkin>(
		`SELECT DISTINCT ON (local_day) ${columns} FROM health.checkins
 WHERE local_day BETWEEN $1::date AND $2::date AND created_at <= $3::timestamptz
 AND created_at < ((local_day+1)::timestamp AT TIME ZONE $4)
 ORDER BY local_day,revision DESC`,
		[from, to, asOf, zone],
	);
}
export async function record(q: Query, owner: string, input: Entry) {
	const { day, energy, fatigue, stress, soreness, revision } = input;
	await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
		`${owner}:checkin:${day}`,
	]);
	const [last] = await q<Checkin>(
		`SELECT ${columns} FROM health.checkins WHERE local_day=$1 ORDER BY revision DESC LIMIT 1`,
		[day],
	);
	if (
		last &&
		(Object.keys(questions) as (keyof typeof questions)[]).every(
			(k) => last[k] === input[k],
		)
	)
		return last;
	if ((last?.revision ?? 0) !== revision) throw new HttpError(409);
	const [saved] = await q<Checkin>(
		`INSERT INTO health.checkins(owner_id,local_day,revision,energy,fatigue,stress,soreness)
 VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${columns}`,
		[owner, day, revision + 1, energy, fatigue, stress, soreness],
	);
	if (!saved) throw Error();
	return saved;
}
