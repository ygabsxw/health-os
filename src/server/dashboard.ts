import { z } from "zod";
import { record } from "../db/checkins.ts";
import type { Database } from "../db/connection.ts";
import { compute, selection } from "../db/lab.ts";
import { monitor } from "../db/monitor.ts";
import { battery, garminDaily, maxGarminHr, status } from "../db/records.ts";
import { modelSettings, profile } from "../db/settings.ts";
import { localDay, shift } from "../engines/contracts.ts";

import { type Overview, summarize } from "../engines/overview.ts";
import { readBody } from "../validation/batches.ts";
import { entry } from "../validation/checkin.ts";
import { isGarminConfigured } from "./garmin.ts";
import { maySave, zone } from "./lab.ts";
import { HttpError, limiter, trustedRequest } from "./security.ts";

const reads = limiter(30),
	writes = limiter(12);
const range = z.strictObject({
	end: z.iso.date().optional(),
	days: z.enum(["30", "90", "180", "365"]).default("30"),
});
function json(value: object, code = 200) {
	return Response.json(value, {
		status: code,
		headers: { "Cache-Control": "private, no-store" },
	});
}
export async function dashboard(
	req: Request,
	db: Database,
	session: () => Promise<string | null>,
	now = new Date(),
) {
	try {
		const owner = await session();
		if (!owner) throw new HttpError(401);
		const url = new URL(req.url);
		const timezone = zone(),
			today = localDay(now, timezone),
			at = now.toISOString();
		if (req.method === "POST") {
			writes();
			if (!trustedRequest(req) || url.search || !maySave())
				throw new HttpError(403);
			const input = entry.parse(await readBody(req, 512));
			if (input.day !== today) throw new HttpError(409);
			const saved = await db(owner, (q) => record(q, owner, input));
			return json({ revision: saved.revision });
		}
		if (req.method !== "GET") throw new HttpError(405);
		reads();
		const params = range.parse(Object.fromEntries(url.searchParams));
		const end = params.end ?? today;
		if (end > today || end < "1900-02-01") throw new HttpError(400);
		const data = await db<Overview>(owner, async (q) => {
			const from = shift(end, 1 - Number(params.days));
			const [
				{ models },
				garminByDay,
				fitMaxHr,
				{ goals, displayName },
				[schema],
			] = await Promise.all([
				selection(q),
				garminDaily(q, from, end, at),
				maxGarminHr(q, at),
				profile(q),
				q("SELECT to_regclass('health.sleep_revisions') IS NOT NULL AS ready"),
			]);
			const cardioSettings = modelSettings(goals, garminByDay, fitMaxHr);
			const { maxHr } = cardioSettings;
			const { results, checkins, edits, mornings } = await compute(
				q,
				owner,
				from,
				end,
				at,
				timezone,
				cardioSettings,
				true,
				true,
			);
			const days = results.map((r) => {
				const item = checkins?.find((s) => s.day === r.day);
				return summarize(
					r,
					models,
					item
						? entry.parse({
								day: item.day,
								revision: item.revision,
								energy: item.energy,
								fatigue: item.fatigue,
								stress: item.stress,
								soreness: item.soreness,
							})
						: null,
					garminByDay.get(r.day) ?? null,
				);
			});
			await monitor(q, from, end, at, days);
			for (const d of days as Overview["days"]) {
				d.edit = edits.get(d.day);
				const m = mornings.get(d.day);
				if (m) d.morning = { energy: m.energy, fatigue: m.fatigue };
			}
			return {
				goals,
				displayName,
				maxHr,
				sleepReady: Boolean(schema?.ready),
				today,
				at,
				zone: timezone,
				days,
				models,
				sources: await status(q),
				battery: end === today ? await battery(q, today, at) : null,
				persistence: !maySave()
					? "blocked"
					: !checkins
						? "migration"
						: "enabled",
				garminEnabled: isGarminConfigured(),
				autoSync: isGarminConfigured() && maySave(),
			};
		});
		return json(data);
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
