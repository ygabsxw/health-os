import { z } from "zod";
import type { Database } from "../db/connection.ts";
import { readJournal, saveJournal } from "../db/journal.ts";
import { localDay, shift } from "../engines/contracts.ts";
import { readBody } from "../validation/batches.ts";
import { change } from "../validation/journal.ts";
import { maySave, zone } from "./lab.ts";
import { HttpError, limiter, trustedRequest } from "./security.ts";

const limit = limiter(70);
const dates = z.strictObject({
	from: z.iso.date().optional(),
	to: z.iso.date().optional(),
});
function json(body: object, status = 200) {
	return Response.json(body, {
		status,
		headers: { "Cache-Control": "private, no-store" },
	});
}
export async function journalApi(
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
			if (!trustedRequest(request) || url.search || !maySave())
				throw new HttpError(403);
			const input = change.parse(await readBody(request, 16384));
			if (input.day > today || input.day < "1900-01-01")
				throw new HttpError(400);
			return json({
				entry: await db(owner, (q) =>
					saveJournal(q, owner, input, timezone, now),
				),
			});
		}
		if (request.method !== "GET") throw new HttpError(405);
		const args = dates.parse(Object.fromEntries(url.searchParams));
		const to = args.to ?? today,
			from = args.from ?? shift(to, -89);
		if (
			to > today ||
			from < "1900-01-01" ||
			from > to ||
			from < shift(to, -179)
		)
			throw new HttpError(400);
		const data = await db(owner, (q) =>
			readJournal(q, owner, from, to, timezone, now),
		);
		return json({ ...data, canSave: data.canSave && maySave() });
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
