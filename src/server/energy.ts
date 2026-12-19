import { z } from "zod";
import type { Database } from "../db/connection.ts";
import { chooseEnergy, energyReport } from "../db/energy.ts";
import { localDay } from "../engines/contracts.ts";
import { readBody } from "../validation/batches.ts";
import { energyChoice, energyWindow } from "../validation/energy.ts";
import { maySave, zone } from "./lab.ts";
import { HttpError, limiter, trustedRequest } from "./security.ts";

const reads = limiter(50),
	writes = limiter(12);
function json(data: object, status = 200) {
	return Response.json(data, {
		status,
		headers: { "Cache-Control": "private, no-store" },
	});
}
export async function energyApi(
	req: Request,
	db: Database,
	session: () => Promise<string | null>,
	now = new Date(),
) {
	try {
		const owner = await session();
		if (!owner) throw new HttpError(401);
		const url = new URL(req.url);
		if (req.method === "POST") {
			writes();
			if (!trustedRequest(req) || url.search || !maySave())
				throw new HttpError(403);
			const { source } = energyChoice.parse(await readBody(req, 256));
			return json(await db(owner, (q) => chooseEnergy(q, owner, source)));
		}
		if (req.method !== "GET") throw new HttpError(405);
		reads();
		const timezone = zone(),
			today = localDay(now, timezone);
		const { day = today, days } = energyWindow.parse(
			Object.fromEntries(url.searchParams),
		);
		if (day > today || day < "1900-02-01") throw new HttpError(400);
		return json(
			await db(owner, (q) =>
				energyReport(
					q,
					owner,
					day,
					days,
					today,
					timezone,
					now.toISOString(),
					maySave(),
				),
			),
		);
	} catch (e) {
		return json(
			{ error: "unavailable" },
			e instanceof HttpError ? e.status : e instanceof z.ZodError ? 400 : 503,
		);
	}
}
