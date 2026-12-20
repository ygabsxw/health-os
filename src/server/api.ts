import { randomUUID } from "node:crypto";
import type { Database } from "../db/connection.ts";
import { canonical, finish, status, writeApple } from "../db/records.ts";
import {
	apple,
	garmin,
	readBody,
	syntheticOnly,
} from "../validation/batches.ts";
import { syncGarmin } from "./garmin.ts";
import {
	bearer,
	HttpError,
	limiter,
	type Scope,
	sha,
	verify,
} from "./security.ts";

const limit = { apple: limiter(60), garmin: limiter(12) };
function json(status: number, body: object) {
	return Response.json(body, {
		status,
		headers: { "Cache-Control": "private, no-store" },
	});
}
export async function getStatus(
	db: Database,
	session: () => Promise<string | null>,
) {
	try {
		const owner = await session();
		if (!owner) return json(401, { error: "unauthorized" });
		return json(200, { sources: await db(owner, status) });
	} catch {
		return json(503, { error: "unavailable" });
	}
}
export async function ingest(
	req: Request,
	scope: Scope,
	db: Database,
	getOwner: () => string,
) {
	const requestId = randomUUID();
	let stage = "request";
	try {
		limit[scope]();
		const hash = bearer(req);
		if (req.headers.has("origin") || new URL(req.url).search)
			throw new HttpError(403);
		const owner = getOwner();
		// Cap the body outside the transaction. Only process a schema-valid batch.
		const value = await readBody(req, scope === "apple" ? 131072 : 1024);
		const parsed = (scope === "apple" ? apple : garmin).safeParse(value);
		if (!parsed.success) throw new HttpError(400);
		const input = parsed.data;
		// Database access for the integration test does not authorize sending health data.
		if (
			process.env.ENABLE_NEON_DB === "true" &&
			process.env.ALLOW_REMOTE_HEALTH !== "true" &&
			!syntheticOnly(input)
		)
			throw new HttpError(403);
		const job = {
			id: requestId,
			scope,
			owner,
			batchId: input.batchId,
			digest: sha(canonical(input)),
		};
		stage = "database_connection";
		const result = await db(owner, async (q) => {
			stage = "database_sync_metadata";
			await verify(q, scope, hash);
			const [lock] = await q<{ locked: boolean }>(
				"SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS locked",
				[owner + scope],
			);
			if (!lock?.locked) throw new HttpError(409);
			const [existing] = await q<{ id: string; digest: string }>(
				"SELECT id,digest FROM health.sync_jobs WHERE provider=$1 AND batch_id=$2 AND state='done'",
				[scope, input.batchId],
			);
			if (existing) {
				if (existing.digest !== job.digest) throw new HttpError(409);
				return {
					jobId: existing.id,
					status: 200,
					accepted: 0,
					duplicates: "records" in input ? input.records.length : 1,
				};
			}
			const [window] = await q<{ n: number }>(
				"SELECT count(*)::int AS n FROM health.sync_jobs WHERE provider=$1 AND created_at>clock_timestamp()-interval '1 minute'",
				[scope],
			);
			if ((window?.n ?? 0) >= (scope === "apple" ? 60 : 12))
				throw new HttpError(429);
			if (!("records" in input)) {
				stage = "garmin_sync";
				const synced = await syncGarmin(q, job, input);
				stage = "database_commit";
				return { jobId: job.id, ...synced };
			}
			stage = "database_apple_write";
			const accepted = await writeApple(q, job, input.records);
			const duplicates = input.records.length - accepted;
			await finish(q, job, accepted, duplicates);
			stage = "database_commit";
			return { jobId: job.id, status: 200, accepted, duplicates };
		});
		const { status, ...counts } = result;
		return json(status, {
			...counts,
			requestId,
			rejected: status === 200 ? 0 : 1,
		});
	} catch (e) {
		const status = e instanceof HttpError ? e.status : 503;
		if (status === 503) {
			console.error("ingest_unavailable", {
				requestId,
				scope,
				stage,
				garminConfigured:
					scope === "garmin"
						? process.env.ENABLE_GARMIN === "true" &&
							!!process.env.GARMIN_API_KEY
						: undefined,
			});
		}
		return json(status, {
			requestId,
			error: "request_denied",
		});
	}
}
