import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Database } from "../db/connection.ts";
import { canonical, finish, writeApple } from "../db/records.ts";
import { apple, readBody } from "../validation/batches.ts";
import { maySave } from "./lab.ts";
import { HttpError, limiter, sha, trustedRequest } from "./security.ts";

const limit = limiter(60);

function json(body: object, status = 200) {
	return Response.json(body, {
		status,
		headers: { "Cache-Control": "private, no-store" },
	});
}

export async function appleXmlImport(
	request: Request,
	db: Database,
	session: () => Promise<string | null>,
) {
	const jobId = randomUUID();
	try {
		const owner = await session();
		if (!owner) throw new HttpError(401);
		if (request.method !== "POST") throw new HttpError(405);
		limit();
		if (!trustedRequest(request) || !maySave() || new URL(request.url).search) {
			throw new HttpError(403);
		}
		const input = apple.parse(await readBody(request, 131072));
		const digest = sha(canonical(input));
		const result = await db(owner, async (q) => {
			await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
				`${owner}:apple:import`,
			]);
			const [existing] = await q<{ id: string; digest: string }>(
				`SELECT id, digest
 FROM health.sync_jobs
 WHERE provider='apple' AND batch_id=$1 AND state='done'`,
				[input.batchId],
			);
			if (existing) {
				if (existing.digest !== digest) throw new HttpError(409);
				return {
					jobId: existing.id,
					accepted: 0,
					duplicates: input.records.length,
				};
			}
			const job = {
				id: jobId,
				scope: "apple" as const,
				owner,
				batchId: input.batchId,
				digest,
			};
			const accepted = await writeApple(q, job, input.records);
			const duplicates = input.records.length - accepted;
			await finish(q, job, accepted, duplicates);
			return { jobId, accepted, duplicates };
		});
		return json(result);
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
