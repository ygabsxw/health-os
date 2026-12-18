import { z } from "zod";
import { record } from "../db/checkins.ts";
import type { Database } from "../db/connection.ts";
import { compute, selection } from "../db/lab.ts";
import { battery, garminDaily, maxGarminHr, status } from "../db/records.ts";
import { loadUserMaxHr } from "../db/settings.ts";
import { defaults, localDay, shift } from "../engines/contracts.ts";
import { median } from "../engines/daily.ts";
import { type Overview, summarize } from "../engines/overview.ts";
import { readBody } from "../validation/batches.ts";
import { entry } from "../validation/checkin.ts";
import { isGarminConfigured } from "./garmin.ts";
import { maySave, zone } from "./lab.ts";
import { HttpError, limiter, trustedRequest } from "./security.ts";

const reads = limiter(30),
	writes = limiter(12);
const range = z.strictObject({ end: z.iso.date().optional() });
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
		const end = range.parse(Object.fromEntries(url.searchParams)).end ?? today;
		if (end > today || end < "1900-02-01") throw new HttpError(400);
		const data = await db<Overview>(owner, async (q) => {
			const from = shift(end, -29);
			const [{ models }, garminByDay, fitMaxHr, savedMaxHr] = await Promise.all(
				[
					selection(q),
					garminDaily(q, from, end, at),
					maxGarminHr(q, at),
					loadUserMaxHr(q),
				],
			);
			const envMaxHr = Number(process.env.USER_MAX_HR);
			const observedHr = Math.max(
				fitMaxHr ?? 0,
				...[...garminByDay.values()].flatMap((g) =>
					g.activities.map((a) => a.avgHr ?? 0),
				),
			);
			const maxHr =
				Number.isFinite(envMaxHr) && envMaxHr >= 120 && envMaxHr <= 230
					? Math.round(envMaxHr)
					: (savedMaxHr ??
						(observedHr > 190 ? Math.min(220, Math.ceil(observedHr)) : 190));
			const restMedian = median(
				[...garminByDay.values()]
					.map((g) => g.restingHeartRate)
					.filter((n): n is number => n !== null && n < maxHr),
			);
			const cardioSettings = {
				...defaults,
				maxHr,
				restHr: restMedian !== null ? Math.round(restMedian) : null,
				banister: "first" as const,
				references: { edwards: 100, exponential: 150, banister: 85 },
			};
			const { results, checkins } = await compute(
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
			return {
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
