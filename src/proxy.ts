import { type NextRequest, NextResponse } from "next/server";
import {
	localSessionAllowed,
	localSessionCookie,
	secureSessionCookie,
} from "./server/local-origin";
export function proxy(req: NextRequest) {
	const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
	const dev = process.env.NODE_ENV === "development";
	const policy = [
		"default-src 'self'",
		"worker-src 'self'",
		"manifest-src 'self'",
		"object-src 'none'",
		"base-uri 'none'",
		"frame-ancestors 'none'",
		"form-action 'self'",
		"script-src 'self' 'nonce-" +
			nonce +
			"' 'strict-dynamic'" +
			(dev ? " 'unsafe-eval'" : ""),
		`style-src 'self' ${dev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
		"img-src 'self' data:",
		`connect-src 'self'${dev ? " ws://localhost:* ws://127.0.0.1:*" : ""}`,
	].join("; ");
	const headers = new Headers(req.headers);
	if (localSessionAllowed(req)) {
		const session = req.cookies.get(localSessionCookie)?.value;
		if (session) {
			const remaining = (headers.get("cookie") ?? "")
				.split(";")
				.map((item) => item.trim())
				.filter((item) => item && !item.startsWith(`${secureSessionCookie}=`));
			headers.set(
				"cookie",
				[
					...remaining,
					`${secureSessionCookie}=${encodeURIComponent(session)}`,
				].join("; "),
			);
		}
	}
	headers.set("Content-Security-Policy", policy);
	const res = NextResponse.next({ request: { headers } });
	res.headers.set("Content-Security-Policy", policy);
	res.headers.set("Cache-Control", "private, no-store");
	return res;
}
export const config = {
	matcher: [
		"/((?!_next/static|_next/image|exercises/|data/|health-180\\.png|health-192\\.png|health-512\\.png|health\\.svg|landscape\\.svg|sw\\.js|offline\\.html|offline\\.css|favicon\\.ico).*)",
	],
};
