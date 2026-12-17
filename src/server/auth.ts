import "server-only";
import { createNeonAuth } from "@neon/auth/next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { localSessionCookie } from "./local-origin";
import { authorize } from "./security";

export function authClient() {
	const baseUrl = process.env.NEON_AUTH_BASE_URL;
	const secret = process.env.NEON_AUTH_COOKIE_SECRET;
	if (
		process.env.ENABLE_NEON_AUTH !== "true" ||
		!baseUrl ||
		!secret ||
		secret.length < 32 ||
		!/^https:\/\/ep-[a-z0-9-]+\.neonauth\.[a-z0-9.-]+\.neon\.tech\/[\w-]+\/auth\/?$/.test(
			baseUrl,
		) ||
		!z.uuid().safeParse(process.env.HEALTH_OWNER_ID).success
	)
		return null;
	return createNeonAuth({
		baseUrl,
		cookies: { secret, sameSite: "strict", sessionDataTtl: 30 },
		logLevel: "silent",
	});
}
export async function sessionOwner() {
	const auth = authClient();
	if (!auth || !(await cookies()).has("__Secure-neon-auth.session_token"))
		return null;
	const { data, error } = await auth.getSession({
		query: { disableCookieCache: "true" },
	});
	if (error) return null;
	return authorize(data, process.env.HEALTH_OWNER_ID);
}

export async function clearSession() {
	const jar = await cookies();
	jar.delete(localSessionCookie);
	for (const cookie of jar.getAll()) {
		if (cookie.name.startsWith("__Secure-neon-auth."))
			jar.set(cookie.name, "", {
				path: "/",
				maxAge: 0,
				secure: true,
				httpOnly: true,
				sameSite: "strict",
			});
	}
}
