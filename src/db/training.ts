import { HttpError, sha } from "../server/security.ts";
import {
	type Command,
	imported,
	importKey,
	type TrainingExtras,
} from "../validation/training.ts";
import type { Workout } from "../validation/workouts.ts";
import type { Query } from "./connection.ts";
import { canonical, garminActivityLabel } from "./records.ts";

type Entry = {
	category: Command["category"];
	entity: string;
	body: Command["value"] | { workoutId: string | null };
};
async function events(q: Query) {
	return q<Entry>(`SELECT DISTINCT ON (category,entity) category,entity,body
 FROM health.training_history ORDER BY category,entity,id DESC`);
}
async function garmin(q: Query) {
	const rows = await q<{
		day: string;
		payload: unknown;
	}>(`SELECT DISTINCT ON (external_id) external_id AS day,payload
 FROM health.raw_records WHERE source='garmin' AND kind='activities'
 ORDER BY external_id DESC,revision DESC LIMIT 60`);
	const found = new Map<string, TrainingExtras["imports"][number]>();
	for (const row of rows) {
		for (const record of Array.isArray(row.payload)
			? row.payload
			: [row.payload]) {
			if (
				!record ||
				typeof record !== "object" ||
				!Number.isSafeInteger(record.activityId) ||
				record.activityId <= 0
			)
				continue;
			const obj = record as Record<string, unknown>;
			const avgHr =
				typeof obj.averageHR === "number" &&
				Number.isFinite(obj.averageHR) &&
				obj.averageHR > 0 &&
				obj.averageHR <= 300
					? obj.averageHR
					: undefined;
			const distanceM =
				typeof obj.distance === "number" &&
				Number.isFinite(obj.distance) &&
				obj.distance >= 0 &&
				obj.distance <= 1e7
					? obj.distance
					: undefined;
			const result = imported.safeParse({
				source: "garmin",
				key: String(record.activityId),
				day: row.day,
				seconds: record.duration,
				label: garminActivityLabel(obj),
				...(avgHr !== undefined ? { avgHr } : {}),
				...(distanceM !== undefined ? { distanceM } : {}),
			});
			if (result.success && !found.has(importKey(result.data)))
				found.set(importKey(result.data), result.data);
		}
	}
	return [...found.values()];
}
export async function trainingLibrary(q: Query, ready: boolean) {
	const [schema] = await q(
		"SELECT to_regclass('health.training_history') IS NOT NULL AS extended",
	);
	const extended = !!schema?.extended;
	const added = extended ? await events(q) : [];
	const edits = new Map<string, Workout>();
	const extras: TrainingExtras = {
		extended,
		originals: {},
		templates: [],
		imports: ready ? await garmin(q) : [],
		links: {},
	};
	for (const row of added) {
		switch (row.category) {
			case "edit":
				edits.set(row.entity, row.body as Workout);
				break;
			case "template":
				extras.templates.push({
					key: row.entity,
					...(row.body as Omit<TrainingExtras["templates"][number], "key">),
				});
				break;
			case "import":
				extras.imports.push(row.body as TrainingExtras["imports"][number]);
				break;
			case "link":
				extras.links[row.entity] = (
					row.body as { workoutId: string | null }
				).workoutId;
				break;
		}
	}
	const rows = ready
		? await q<{ details: Workout }>(
				"SELECT details FROM health.workouts ORDER BY started_at DESC,id DESC LIMIT 500",
			)
		: [];
	const items = rows.map(({ details }) => edits.get(details.id) ?? details);
	for (const item of items) extras.originals[item.id] = sha(canonical(item));
	return { ...extras, items };
}

export async function trainingChange(
	q: Query,
	owner: string,
	input: Command,
	now: Date,
) {
	const { category, value } = input;
	let key: string;
	if (category === "edit") {
		key = value.id;
		const [row] = await q<{ details: Workout }>(
			"SELECT details FROM health.workouts WHERE id=$1",
			[key],
		);
		if (!row) throw new HttpError(404);
		const [edit] = await q<Entry>(
			"SELECT body FROM health.training_history WHERE category='edit' AND entity=$1 ORDER BY id DESC LIMIT 1",
			[key],
		);
		const current = canonical(edit?.body ?? row.details);
		if (current === canonical(value)) return;
		if (sha(current) !== input.previous || value.kind !== row.details.kind)
			throw new HttpError(409);
		const start = Date.parse(value.startedAt);
		if (
			start < Date.UTC(1900, 0, 1) ||
			start + value.minutes * 60000 > now.getTime()
		)
			throw new HttpError(400);
	} else if (category === "import") {
		key = importKey(value);
		if (
			!value.start ||
			Date.parse(value.start) + value.seconds * 1000 > now.getTime()
		)
			throw new HttpError(400);
	} else {
		key = input.key;
		if (category === "link") {
			if (value !== null) {
				const [target] = await q<{ kind: string }>(
					"SELECT details->>'kind' AS kind FROM health.workouts WHERE id=$1",
					[value],
				);
				if (!target) throw new HttpError(404);
				const { imports, links } = await trainingLibrary(q, true);
				const item = imports.find((i) => importKey(i) === key);
				if (!item) throw new HttpError(404);
				if (item.kind && target.kind !== item.kind) throw new HttpError(409);
				if (
					(links[key] && links[key] !== value) ||
					Object.entries(links).some(
						([existing, id]) =>
							existing !== key &&
							id === value &&
							existing.startsWith(`${item.source}:`),
					)
				)
					throw new HttpError(409);
			} else if (
				!(await events(q)).some(
					(e) => e.category === "link" && e.entity === key,
				)
			) {
				throw new HttpError(404);
			}
		}
	}
	const [prior] = await q<Entry>(
		"SELECT body FROM health.training_history WHERE category=$1 AND entity=$2 ORDER BY id DESC LIMIT 1",
		[category, key],
	);
	const encoded = canonical(category === "link" ? { workoutId: value } : value);
	if (prior && canonical(prior.body) === encoded) return;
	if (prior && category === "import") throw new HttpError(409);
	await q(
		"INSERT INTO health.training_history(owner_id,id,category,entity,body) SELECT $1,coalesce(max(id),0)+1,$2,$3,$4 FROM health.training_history WHERE owner_id=$1",
		[owner, category, key, encoded],
	);
}
