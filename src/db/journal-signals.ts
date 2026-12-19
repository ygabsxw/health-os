import type { Check } from "../validation/journal.ts";
import type { Query } from "./connection.ts";
export async function ready(q: Query) {
	const [row] = await q(
		"SELECT to_regclass('health.journal_revisions') IS NOT NULL AS ready",
	);
	return !!row?.ready;
}

type Signal = Pick<Check, "energy" | "muscles" | "fatigue" | "period"> & {
	id: string;
	day: string;
	at: string;
};
export async function journalSignals(
	q: Query,
	from: string,
	to: string,
	asOf: string,
): Promise<Signal[]> {
	if (!(await ready(q))) return [];
	const rows = await q<{ id: string; day: string; at: string; body: Check }>(
		`
 SELECT id,day::text AS day,occurred_at::text AS at,body FROM health.journal_revisions j
 WHERE day BETWEEN $1 AND $2 AND occurred_at<=$3 AND created_at<=$3 AND NOT deleted AND body->>'kind'='checkin'
 AND NOT EXISTS(SELECT 1 FROM health.journal_revisions n WHERE n.owner_id=j.owner_id AND n.id=j.id
 AND n.revision>j.revision AND n.created_at<=$3) ORDER BY occurred_at,id`,
		[from, to, asOf],
	);
	return rows.map(({ id, day, at, body }) => ({
		id,
		day,
		at: new Date(at).toISOString(),
		energy: body.energy,
		fatigue: body.fatigue,
		period: body.period,
		muscles: body.muscles,
	}));
}
