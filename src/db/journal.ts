import { defaults, localDay, type Selection } from "../engines/contracts.ts";
import { HttpError } from "../server/security.ts";
import {
	builtins,
	type Change,
	clockTime,
	type JournalData,
	type Linked,
	validAnswer,
} from "../validation/journal.ts";
import { importKey } from "../validation/training.ts";
import type { Query } from "./connection.ts";
import { ready } from "./journal-signals.ts";
import { compute, selection } from "./lab.ts";
import { canonical, garminDaily } from "./records.ts";
import { trainingLibrary } from "./training.ts";

export { journalSignals } from "./journal-signals.ts";

const columns =
	"id,revision,day::text AS day,to_char(occurred_at AT TIME ZONE zone,'HH24:MI') AS time,body,deleted";
async function latest(q: Query, id: string) {
	const [row] = await q<Change>(
		`SELECT ${columns} FROM health.journal_revisions WHERE id=$1 ORDER BY revision DESC LIMIT 1`,
		[id],
	);
	return row;
}
export async function saveJournal(
	q: Query,
	owner: string,
	input: Change,
	zone: string,
	now: Date,
) {
	const { id, revision, day, time, body, deleted = false } = input;
	await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
		`${owner}:journal`,
	]);
	const prior = await latest(q, id);
	if (
		prior &&
		prior.day === day &&
		prior.time === time &&
		prior.deleted === deleted &&
		canonical(prior.body) === canonical(body)
	)
		return prior;
	if (
		(prior?.revision ?? 0) !== revision ||
		prior?.deleted ||
		(prior && prior.body.kind !== body.kind)
	)
		throw new HttpError(409);
	const preset = builtins.find((h) => h.id === id);
	if (
		(preset && body.kind !== "definition") ||
		(deleted && (!prior || body.kind === "definition"))
	)
		throw new HttpError(400);
	if (body.kind === "definition") {
		const old = prior?.body.kind === "definition" ? prior.body : preset;
		if (
			old &&
			(old.type !== body.type ||
				old.unit !== body.unit ||
				old.options?.some((o) => !body.options?.includes(o)))
		)
			throw new HttpError(400);
	}
	if (body.kind === "event" && !deleted) {
		const habit =
			(await latest(q, body.habit))?.body ??
			builtins.find((h) => h.id === body.habit);
		if (
			habit?.kind !== "definition" ||
			(habit.paused && !prior) ||
			!validAnswer(habit, body.value) ||
			(prior?.body.kind === "event" && prior.body.habit !== body.habit)
		)
			throw new HttpError(400);
	}
	const [saved] = await q<Change>(
		`WITH stamp AS (SELECT $4::date+$5::time AS wall)
 INSERT INTO health.journal_revisions(owner_id,id,revision,day,occurred_at,zone,body,deleted)
 SELECT $1,$2,$3,$4,wall AT TIME ZONE $6,$6,$7,$8 FROM stamp
 WHERE (wall AT TIME ZONE $6) <= $9::timestamptz AND ((wall AT TIME ZONE $6) AT TIME ZONE $6)=wall
 RETURNING ${columns}`,
		[
			owner,
			id,
			revision + 1,
			day,
			time,
			zone,
			canonical(deleted ? prior?.body : body),
			deleted,
			now.toISOString(),
		],
	);
	if (!saved) throw new HttpError(400);
	return saved;
}

export async function readJournal(
	q: Query,
	owner: string,
	from: string,
	to: string,
	zone: string,
	now: Date,
	precomputed?: {
		computed?: Awaited<ReturnType<typeof compute>>;
		models?: Selection;
		garmin?: Awaited<ReturnType<typeof garminDaily>>;
		training?: Awaited<ReturnType<typeof trainingLibrary>>;
	},
): Promise<JournalData> {
	const canSave = await ready(q);
	const entries = canSave
		? await q<Change>(
				`
 SELECT ${columns} FROM health.journal_revisions j
 WHERE ((day BETWEEN $1 AND $2) OR body->>'kind'='definition') AND NOT deleted
 AND NOT EXISTS(SELECT 1 FROM health.journal_revisions n WHERE n.owner_id=j.owner_id AND n.id=j.id AND n.revision>j.revision)
 ORDER BY occurred_at,id`,
				[from, to],
			)
		: [];
	const links: Linked[] = [];
	const at = now.toISOString();
	const { results, checkins, edits } =
		precomputed?.computed ??
		(await compute(q, owner, from, to, at, zone, defaults, true, true));
	const models = precomputed?.models ?? (await selection(q)).models;
	const garmin = precomputed?.garmin ?? (await garminDaily(q, from, to, at));
	const training = precomputed?.training ?? (await trainingLibrary(q, true));
	const outcomes: JournalData["outcomes"] = {};
	for (const r of results) {
		const g = garmin.get(r.day);
		outcomes[r.day] = {
			hrv: g?.hrvAvg ?? null,
			rhr: g?.restingHeartRate ?? null,
			sleep: r.sleep.minutes,
			recovery: r.recovery[models.recovery].value,
		};
		if (r.sleep.minutes !== null)
			links.push({
				day: r.day,
				source: edits.get(r.day)?.sessions.some((s) => !s.nap)
					? "Sono · manual"
					: "Sono · Garmin",
				href: "/",
				label: `${Math.round(r.sleep.minutes)} min de sono`,
			});
		for (const a of g?.activities ?? [])
			if (!training.links[`garmin:${a.id}`])
				links.push({
					day: r.day,
					source: "Garmin",
					href: "/treinos",
					label: `${a.name} · ${Math.round(a.durationSec / 60)} min`,
					modality: a.name,
				});
	}
	for (const item of training.imports)
		if (
			item.source === "apple" &&
			!training.links[importKey(item)] &&
			item.day >= from &&
			item.day <= to
		)
			links.push({
				day: item.day,
				source: "Apple Saúde",
				href: "/treinos",
				time: item.start ? clockTime(new Date(item.start), zone) : undefined,
				label: item.label,
				modality: item.label,
			});
	for (const item of training.items) {
		const start = new Date(item.startedAt),
			day = localDay(start, zone);
		if (day < from || day > to) continue;
		const modality = item.kind === "strength" ? "Musculação" : "Jiu-Jitsu";
		links.push({
			day,
			source: "Treinos",
			href: "/treinos",
			time: clockTime(start, zone),
			modality,
			label: `${modality} · ${item.minutes} min${item.rpe === undefined ? "" : ` · RPE ${item.rpe}`}`,
		});
	}
	for (const c of checkins ?? [])
		links.push({
			day: c.day,
			source: "Hoje",
			href: "/",
			time: clockTime(new Date(c.updated), zone),
			label: `Energia ${c.energy} · Fadiga ${c.fatigue} · Estresse ${c.stress} · Dor ${c.soreness}`,
			energy: c.energy,
			fatigue: c.fatigue,
		});
	const meals = await q<{
		day: string;
		kind: string;
		body: { name?: string; time?: string; amount?: number };
	}>(
		`SELECT day::text AS day,kind,body FROM health.nutrition_history j
 WHERE NOT (j.body ? 'removed') AND kind IN ('meal','water','creatine') AND day BETWEEN $1 AND $2
 AND NOT EXISTS (SELECT 1 FROM health.nutrition_history n WHERE n.owner_id=j.owner_id AND n.id=j.id AND n.kind=j.kind AND n.revision>j.revision)`,
		[from, to],
	);
	for (const { day, kind, body } of meals)
		links.push({
			day,
			time: body.time,
			source: "Nutrição",
			href: "/nutricao",
			label:
				kind === "meal"
					? (body.name ?? "Refeição")
					: kind === "water"
						? `Água · ${body.amount} mL`
						: `Creatina · ${body.amount} g`,
		});
	const diary = await q<{
		day: string;
		body: { text: string; rest: boolean; caffeineMg: number | null };
	}>(
		"SELECT DISTINCT ON(day) day::text AS day,body FROM health.diary_entries WHERE day BETWEEN $1 AND $2 ORDER BY day,revision DESC",
		[from, to],
	);
	for (const { day, body } of diary)
		links.push({
			day,
			source: "Insights",
			href: "/insights",
			label:
				[
					body.text,
					body.rest ? "Descanso" : "",
					body.caffeineMg === null ? "" : `Cafeína · ${body.caffeineMg} mg`,
				]
					.filter(Boolean)
					.join(" · ") || "Diário",
		});
	return { entries, links, outcomes, canSave };
}
