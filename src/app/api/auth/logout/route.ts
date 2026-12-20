import { authClient, clearSession } from "@/server/auth";
import {
	clientKey,
	HttpError,
	limiter,
	trustedRequest,
} from "@/server/security";

const logoutLimit = limiter(20);
export async function POST(req: Request) {
	try {
		logoutLimit(clientKey(req));
	} catch (error) {
		return new Response(null, {
			status: error instanceof HttpError ? error.status : 429,
		});
	}
	if (!trustedRequest(req)) return new Response(null, { status: 403 });
	let revoked = false;
	try {
		const auth = authClient();
		if (auth) revoked = !(await auth.signOut()).error;
	} catch {}
	await clearSession();
	return new Response(null, {
		status: 303,
		headers: {
			Location: revoked ? "/" : "/?logout=local",
			"Clear-Site-Data": '"cache", "storage"',
			"Cache-Control": "no-store",
		},
	});
}
