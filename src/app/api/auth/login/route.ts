import { cookies } from "next/headers";
import { z } from "zod";
import { authClient, clearSession } from "@/server/auth";
import {
	localSessionAllowed,
	localSessionCookie,
	secureSessionCookie,
} from "@/server/local-origin";
import { authorize, limiter, trustedRequest } from "@/server/security";
import { readBody } from "@/validation/batches";

const limit = limiter(8);
const credentials = z.strictObject({
	email: z.email().max(254),
	password: z.string().min(1).max(256),
});
export async function POST(req: Request) {
	if (!trustedRequest(req)) return new Response(null, { status: 403 });
	try {
		limit();
	} catch {
		return new Response(null, { status: 429 });
	}
	try {
		const auth = authClient();
		if (!auth) return new Response(null, { status: 503 });
		const input = credentials.safeParse(await readBody(req, 2048));
		if (!input.success) return new Response(null, { status: 400 });
		const result = await auth.signIn.email(input.data);
		if (!result.error && authorize(result.data, process.env.HEALTH_OWNER_ID)) {
			if (localSessionAllowed(req)) {
				const jar = await cookies();
				const session = jar.get(secureSessionCookie)?.value;
				if (!session) return new Response(null, { status: 503 });
				jar.set(localSessionCookie, session, {
					path: "/",
					httpOnly: true,
					sameSite: "strict",
					maxAge: 3600,
				});
			}
			return new Response(null, { status: 204 });
		}
		if (result.data) {
			try {
				await auth.signOut();
			} finally {
				await clearSession();
			}
		}
	} catch {
		/* No upstream details or credentials in logs. */
	}
	return new Response(null, { status: 401 });
}
