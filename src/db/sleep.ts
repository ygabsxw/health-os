import { z } from "zod";
import { localDay } from "../engines/contracts.ts";
import { HttpError } from "../server/security.ts";
import type { Query } from "./connection.ts";
import { canonical } from "./records.ts";

const session = z.strictObject({
	start: z.iso.datetime(),
	wake: z.iso.datetime(),
	nap: z.boolean(),
	awake: z.int().min(0).max(1440),
});
export const sleepInput = z.strictObject({
	day: z.iso.date(),
	revision: z.int().nonnegative(),
	sessions: z.array(session).max(10),
	freeDay: z.boolean().nullable(),
	quality: z.int().min(0).max(10).nullable(),
	noNaps: z.boolean(),
});
export type SleepEdit = z.infer<typeof sleepInput>;
export async function sleepEdits(
	q: Query,
	from: string,
	to: string,
	asOf: string,
) {
	const [schema] = await q(
		"SELECT to_regclass('health.sleep_revisions') IS NOT NULL AS ready",
	);
	const map = new Map<string, SleepEdit>();
	if (schema?.ready) {
		const rows = await q<{
			day: string;
			revision: number;
			body: Omit<SleepEdit, "day" | "revision">;
		}>(
			`SELECT DISTINCT ON(day) day::text,revision,body FROM health.sleep_revisions WHERE day BETWEEN $1 AND $2 AND created_at<=$3 ORDER BY day,revision DESC`,
			[from, to, asOf],
		);
		for (const row of rows)
			map.set(row.day, { day: row.day, revision: row.revision, ...row.body });
	}
	return map;
}

export async function saveSleep(
	q: Query,
	owner: string,
	input: SleepEdit,
	zone: string,
	now: Date,
) {
	const { revision, day, ...body } = input;
	if (
		day > localDay(now, zone) ||
		day < "1900-02-01" ||
		body.sessions.filter((s) => !s.nap).length > 1 ||
		(body.noNaps && body.sessions.some((s) => s.nap))
	)
		throw new HttpError(400);
	body.sessions.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
	let end = Number.NEGATIVE_INFINITY;
	for (const s of body.sessions) {
		const start = Date.parse(s.start),
			wake = Date.parse(s.wake);
		if (
			start < end ||
			wake > now.getTime() ||
			localDay(new Date(wake), zone) !== day ||
			wake - start <= s.awake * 60000 ||
			wake - start > 86400000
		)
			throw new HttpError(400);
		end = wake;
	}
	await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
		`${owner}:sleep`,
	]);
	const [previous] = await q<{ revision: number; body: unknown }>(
		"SELECT revision,body FROM health.sleep_revisions WHERE day=$1 ORDER BY revision DESC LIMIT 1",
		[day],
	);
	if (previous && canonical(previous.body) === canonical(body))
		return previous.revision;
	if ((previous?.revision ?? 0) !== revision) throw new HttpError(409);
	const [overlap] = await q(
		`WITH latest AS (SELECT DISTINCT ON(day) day,body FROM health.sleep_revisions WHERE day BETWEEN $1::date-2 AND $1::date+2 AND day<>$1 ORDER BY day,revision DESC)
 SELECT 1 FROM latest,jsonb_array_elements(body->'sessions') a,jsonb_array_elements($2::jsonb) b
 WHERE (a->>'start')::timestamptz < (b->>'wake')::timestamptz AND (a->>'wake')::timestamptz > (b->>'start')::timestamptz LIMIT 1`,
		[day, JSON.stringify(body.sessions)],
	);
	if (overlap) throw new HttpError(409);
	await q(
		"INSERT INTO health.sleep_revisions(owner_id,day,revision,body) VALUES($1,$2,$3,$4::jsonb)",
		[owner, day, revision + 1, canonical(body)],
	);
	return revision + 1;
}
