import { database } from "@/db/connection";
import { saveSleep, sleepInput } from "@/db/sleep";
import { sessionOwner } from "@/server/auth";
import { maySave, zone } from "@/server/lab";
import { HttpError, limiter, trustedRequest } from "@/server/security";
import { readBody } from "@/validation/batches";

const limit = limiter(20);
export async function POST(req: Request) {
	const headers = { "Cache-Control": "private, no-store" };
	try {
		const owner = await sessionOwner();
		if (!owner) throw new HttpError(401);
		limit();
		if (!trustedRequest(req) || !maySave()) throw new HttpError(403);
		const input = sleepInput.safeParse(await readBody(req, 8192));
		if (!input.success) throw new HttpError(400);
		const revision = await database(owner, (q) =>
			saveSleep(q, owner, input.data, zone(), new Date()),
		);
		return Response.json({ revision }, { headers });
	} catch (error) {
		return Response.json(
			{ error: "unavailable" },
			{ headers, status: error instanceof HttpError ? error.status : 503 },
		);
	}
}
