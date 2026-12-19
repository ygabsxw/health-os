import { z } from "zod";
import type { Database } from "../db/connection.ts";
import { journalSignals } from "../db/journal.ts";
import { canonical } from "../db/records.ts";
import { profile } from "../db/settings.ts";
import {
	importBatch,
	trainingChange,
	trainingLibrary,
} from "../db/training.ts";
import { defaults } from "../engines/contracts.ts";
import { load } from "../engines/load.ts";
import { readBody } from "../validation/batches.ts";
import { command } from "../validation/training.ts";
import { type Workout, workout } from "../validation/workouts.ts";
import { maySave } from "./lab.ts";
import { HttpError, limiter, trustedRequest } from "./security.ts";

const limit = limiter(30);
function json(body: object, status = 200) {
	return Response.json(body, {
		status,
		headers: { "Cache-Control": "private, no-store" },
	});
}
export async function workouts(
	req: Request,
	db: Database,
	session: () => Promise<string | null>,
	now = new Date(),
) {
	try {
		const owner = await session();
		if (!owner) throw new HttpError(401);
		limit();
		if (req.method === "GET") {
			return json(
				await db(owner, async (q) => {
					const id = req.headers.get("X-Activity");
					if (id !== null) {
						if (!/^\d{1,20}$/.test(id)) throw new HttpError(400);
						const [fit] = await q<{ payload: unknown }>(
							"SELECT payload FROM health.raw_records WHERE source='garmin' AND kind='activity_hr' AND external_id=$1 ORDER BY revision DESC LIMIT 1",
							[id],
						);
						if (!fit) throw new HttpError(404);
						const session = z
							.object({
								durationSeconds: z.number().positive().max(86400),
								samples: z
									.array(
										z.strictObject({
											second: z.number().nonnegative().max(86400),
											bpm: z.number().positive().max(300),
										}),
									)
									.min(2)
									.max(86401),
							})
							.refine((s) =>
								s.samples.every(
									(p, i) =>
										p.second <= s.durationSeconds &&
										p.second > (s.samples[i - 1]?.second ?? -1),
								),
							)
							.parse(fit.payload);
						const { goals } = await profile(q),
							env = Number(process.env.USER_MAX_HR);
						const configured = env >= 120 && env <= 230 ? env : goals.maxHr;
						const maxHr =
							configured ??
							Math.min(
								220,
								session.samples.reduce((n, s) => Math.max(n, s.bpm), 190),
							);
						const result = load(
							{ day: "", sessions: [session] },
							{
								...defaults,
								zones: goals.zones ?? defaults.zones,
								maxHr,
								references: {
									...defaults.references,
									edwards: goals.references?.edwards ?? 100,
								},
							},
						);
						return {
							session,
							maxHr,
							reference: goals.references?.edwards ?? 100,
							estimated: !configured,
							trimp: result.edwards.value,
							strain: result.edwards.strain,
							zones: result.zoneMinutes?.[0],
							coverage: result.edwards.coverage,
						};
					}
					const [schema] = await q(
						"SELECT to_regclass('health.workouts') IS NOT NULL AS ready",
					);
					return {
						ready: !!schema?.ready,
						canSave: maySave(),
						...(await trainingLibrary(q, !!schema?.ready)),
						feedback: (
							await journalSignals(
								q,
								"1900-01-01",
								"9999-12-31",
								now.toISOString(),
							)
						).filter((s) => s.muscles?.length),
					};
				}),
			);
		}
		if (req.method !== "POST" && req.method !== "PATCH")
			throw new HttpError(405);
		if (!trustedRequest(req) || !maySave() || new URL(req.url).search)
			throw new HttpError(403);
		if (req.method === "PATCH") {
			const body = await readBody(req, 65536);
			const changes = Array.isArray(body)
				? z.array(command).min(1).max(50).parse(body)
				: [command.parse(body)];
			if (
				changes.length > 1 &&
				changes.some((change) => change.category !== "import")
			)
				throw new HttpError(400);
			await db(owner, async (q) => {
				await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
					`${owner}:training`,
				]);
				if (changes.every((change) => change.category === "import")) {
					await importBatch(
						q,
						owner,
						changes.map((change) => change.value),
						now,
					);
				} else if (changes[0]) await trainingChange(q, owner, changes[0], now);
			});
			return json({ saved: true });
		}
		const input = workout.parse(await readBody(req, 32768));
		const start = Date.parse(input.startedAt);
		if (
			start + input.minutes * 60000 > now.getTime() ||
			start < Date.UTC(1900, 0, 1)
		)
			throw new HttpError(400);
		await db(owner, async (q) => {
			const encoded = canonical(input);
			await q(
				"INSERT INTO health.workouts(owner_id,id,started_at,details) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING",
				[owner, input.id, input.startedAt, encoded],
			);
			const [row] = await q<{ details: Workout }>(
				"SELECT details FROM health.workouts WHERE id=$1",
				[input.id],
			);
			if (!row || canonical(row.details) !== encoded) throw new HttpError(409);
		});
		return json({ id: input.id });
	} catch (error) {
		return json(
			{ error: "unavailable" },
			error instanceof HttpError
				? error.status
				: error instanceof z.ZodError
					? 400
					: 503,
		);
	}
}
