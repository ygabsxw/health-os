import { z } from "zod";
import type { Database } from "../db/connection.ts";
import { choose, compute, history, selection } from "../db/lab.ts";
import {
	defaults,
	localDay,
	selectionSchema,
	settingsSchema,
	version,
} from "../engines/contracts.ts";
import { readBody } from "../validation/batches.ts";
import { HttpError, limiter, trustedRequest } from "./security.ts";

const windowFields = { from: z.iso.date().min(10), to: z.iso.date() };
const requestSchema = z.strictObject({
	...windowFields,
	version: z.literal(version),
	dryRun: z.boolean(),
	retroactive: z.boolean().optional(),
	settings: settingsSchema.optional(),
});
const filters = z.strictObject({
	...windowFields,
	metric: z.enum(["sleep", "load", "recovery"]).optional(),
	version: z
		.string()
		.regex(/^\d+\.\d+\.\d+$/)
		.optional(),
});
const limit = limiter(30);
export const zone = () => process.env.APP_TIMEZONE || "America/Sao_Paulo";
export function maySave() {
	return (
		process.env.ENABLE_NEON_DB !== "true" ||
		process.env.ALLOW_REMOTE_HEALTH === "true"
	);
}
function json(data: object, status = 200) {
	return Response.json(data, {
		status,
		headers: { "Cache-Control": "private, no-store" },
	});
}
export async function labApi(
	req: Request,
	action: "selection" | "recompute" | "metrics",
	db: Database,
	session: () => Promise<string | null>,
) {
	try {
		const owner = await session();
		if (!owner) throw new HttpError(401);
		limit();
		const url = new URL(req.url);
		if (action !== "metrics" && (!trustedRequest(req) || url.search))
			throw new HttpError(403);
		if (action === "selection") {
			if (!maySave()) throw new HttpError(403);
			const selected = selectionSchema.parse(await readBody(req, 512));
			return json(await db(owner, (q) => choose(q, owner, selected)));
		}
		const now = new Date();
		const timezone = zone();
		const input =
			action === "metrics"
				? filters.parse(Object.fromEntries(url.searchParams))
				: requestSchema.parse(await readBody(req, 2048));
		const { from, to } = input;
		if (
			from < "1900-01-01" ||
			from > to ||
			to > localDay(now, timezone) ||
			Date.parse(to) - Date.parse(from) > 30 * 86400000
		)
			throw new HttpError(400);
		if (!("dryRun" in input))
			return json(
				await db(owner, async (q) => ({
					...(await selection(q)),
					runs: await history(q, from, to, input.metric, input.version),
				})),
			);
		if (!input.dryRun && !maySave()) throw new HttpError(403);
		const { results, inserted, configHash } = await db(owner, (q) =>
			compute(
				q,
				owner,
				from,
				to,
				now.toISOString(),
				timezone,
				input.settings ?? defaults,
				input.dryRun,
				input.retroactive,
			),
		);
		return json({ results, inserted, configHash });
	} catch (e) {
		return json(
			{ error: "request_denied" },
			e instanceof HttpError ? e.status : e instanceof z.ZodError ? 400 : 503,
		);
	}
}
