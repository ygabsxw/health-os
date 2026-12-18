import { z } from "zod";
import { type Database, database, ownerId } from "../db/connection.ts";
import { readBody } from "../validation/batches.ts";
import { isGarminConfigured, syncGarminBatch } from "./garmin.ts";
import { HttpError, limiter, trustedRequest } from "./security.ts";

const limit = limiter(12);
const requestSchema = z.strictObject({
	days: z.int().min(1).max(7).optional(),
	offset: z.int().min(0).max(29).optional(),
});

function json(status: number, body: object) {
	return Response.json(body, {
		status,
		headers: { "Cache-Control": "private, no-store" },
	});
}

export async function runGarminUiSync(
	req: Request,
	db: Database,
	session: () => Promise<string | null>,
) {
	try {
		const owner = await session();
		if (!owner) throw new HttpError(401);
		limit();
		if (!trustedRequest(req) || new URL(req.url).search)
			throw new HttpError(403);
		const hasBody =
			req.body !== null &&
			(req.headers.has("content-type") ||
				Number(req.headers.get("content-length") || "0") > 0);
		const raw = hasBody ? await readBody(req, 256) : {};
		const parsed = requestSchema.parse(raw);
		const { status, ...counts } = await syncGarminBatch(db, owner, {
			days: parsed.days ?? 2,
			offset: parsed.offset ?? 0,
			trigger: "manual",
		});
		return json(status, counts);
	} catch (error) {
		const status =
			error instanceof HttpError
				? error.status
				: error instanceof z.ZodError
					? 400
					: 503;
		return json(status, {
			error: status === 429 ? "rate_limit" : "request_denied",
		});
	}
}

export async function runScheduledGarminSync(
	db: Database = database,
	getOwner: () => string = ownerId,
) {
	if (
		!isGarminConfigured() ||
		(process.env.ENABLE_NEON_DB === "true" &&
			process.env.ALLOW_REMOTE_HEALTH !== "true")
	) {
		return { skipped: true as const };
	}
	try {
		const result = await syncGarminBatch(db, getOwner(), {
			days: 2,
			trigger: "cron",
		});
		console.info("garmin_cron_sync", {
			status: result.status,
			accepted: result.accepted,
			duplicates: result.duplicates,
			empty: result.empty,
			failed: result.failed,
		});
		return { skipped: false as const, ...result };
	} catch (error) {
		console.error("garmin_cron_sync_failed", {
			message: error instanceof Error ? error.message : "unknown",
		});
		return { skipped: false as const, status: 503 };
	}
}
