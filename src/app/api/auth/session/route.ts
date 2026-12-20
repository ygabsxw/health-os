import { sessionOwner } from "@/server/auth";
import { clientKey, HttpError, limiter } from "@/server/security";

const sessionLimit = limiter(60);
export async function GET(req: Request) {
	try {
		sessionLimit(clientKey(req));
	} catch (error) {
		return new Response(null, {
			status: error instanceof HttpError ? error.status : 429,
		});
	}
	const owner = await sessionOwner().catch(() => null);
	return new Response(null, {
		status: owner ? 204 : 401,
		headers: { "Cache-Control": "private, no-store" },
	});
}
