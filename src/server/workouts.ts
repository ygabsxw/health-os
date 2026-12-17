import { z } from "zod";
import type { Database } from "../db/connection.ts";
import { canonical } from "../db/records.ts";
import { trainingChange, trainingLibrary } from "../db/training.ts";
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
					const [schema] = await q(
						"SELECT to_regclass('health.workouts') IS NOT NULL AS ready",
					);
					return {
						ready: !!schema?.ready,
						canSave: maySave(),
						...(await trainingLibrary(q, !!schema?.ready)),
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
				for (const change of changes)
					await trainingChange(q, owner, change, now);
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
