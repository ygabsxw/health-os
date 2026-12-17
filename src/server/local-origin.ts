export const secureSessionCookie = "__Secure-neon-auth.session_token";
export const localSessionCookie = "health-os.local-session";

export function requestOrigin(request: Request) {
	const url = new URL(request.url);
	const host = request.headers.get("host");
	if (!host) return url.origin;
	if (!/^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::\d{1,5})?$/i.test(host)) return null;
	try {
		return new URL(`${url.protocol}//${host}`).origin;
	} catch {
		return null;
	}
}

export function isLoopbackHttp(origin: string | null) {
	if (!origin) return false;
	const url = new URL(origin);
	return (
		url.protocol === "http:" &&
		["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
	);
}

export function localSessionAllowed(request: Request) {
	return (
		process.env.NODE_ENV === "development" &&
		isLoopbackHttp(requestOrigin(request))
	);
}
