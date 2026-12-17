import { z } from "zod";
import type { Database } from "../db/connection.ts";
import { reportDays, saveDiary } from "../db/insights.ts";
import { localDay, shift } from "../engines/contracts.ts";
import { readBody } from "../validation/batches.ts";
import { diaryInput } from "../validation/insights.ts";
import { maySave, zone } from "./lab.ts";
import { HttpError, limiter, trustedRequest } from "./security.ts";

const limit = limiter(36);
const dates = z.strictObject({
	end: z.iso.date().optional(),
	days: z.enum(["7", "30"]).optional(),
});
function json(body: object, status = 200) {
	return Response.json(body, {
		status,
		headers: { "Cache-Control": "private, no-store" },
	});
}
export async function insights(
	request: Request,
	db: Database,
	session: () => Promise<string | null>,
	now = new Date(),
) {
	try {
		const owner = await session();
		if (!owner) throw new HttpError(401);
		limit();
		const timezone = zone(),
			today = localDay(now, timezone),
			url = new URL(request.url);
		if (request.method === "POST") {
			if (!trustedRequest(request) || !maySave() || url.search)
				throw new HttpError(403);
			const input = diaryInput.parse(await readBody(request, 16384));
			if (input.day < "1900-01-01" || input.day > today)
				throw new HttpError(400);
			return json({
				entry: await db(owner, (q) => saveDiary(q, owner, input)),
			});
		}
		if (request.method !== "GET") throw new HttpError(405);
		const parsed = dates.parse(Object.fromEntries(url.searchParams));
		const end = parsed.end ?? today,
			days = parsed.days === "30" ? 30 : 7;
		if (end > today || end < "1900-03-01") throw new HttpError(400);
		const result = await db(owner, (q) =>
			reportDays(q, owner, shift(end, 1 - days * 2), end, now, timezone),
		);
		return json({
			today,
			end,
			days,
			entries: result.records,
			ready: result.ready,
			canSave: result.ready && maySave(),
		});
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
