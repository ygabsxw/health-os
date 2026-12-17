import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST as login } from "../src/app/api/auth/login/route.ts";
import { POST as logout } from "../src/app/api/auth/logout/route.ts";
import { sessionOwner } from "../src/server/auth.ts";

const synthetic = vi.hoisted(() => ({
	signIn: { email: vi.fn() },
	signOut: vi.fn(),
	getSession: vi.fn(),
	set: vi.fn(),
	delete: vi.fn(),
	get: vi.fn(),
	has: vi.fn(() => true),
	getAll: () => [{ name: "__Secure-neon-auth.session_token" }],
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => synthetic }));
vi.mock("@neon/auth/next/server", () => ({ createNeonAuth: () => synthetic }));
const id = randomUUID();
const origin = "http://localhost:3000";
const request = () =>
	new Request(origin, {
		method: "POST",
		headers: { origin, "Content-Type": "application/json" },
		body: JSON.stringify({
			email: "synthetic@example.invalid",
			password: "synthetic-only",
		}),
	});
beforeEach(() => {
	vi.stubEnv("ENABLE_NEON_AUTH", "true");
	vi.stubEnv("APP_ORIGIN", origin);
	vi.stubEnv("HEALTH_OWNER_ID", id);
	vi.stubEnv(
		"NEON_AUTH_BASE_URL",
		"https://ep-synthetic.neonauth.c-8.us-east-2.aws.neon.tech/test/auth",
	);
	vi.stubEnv("NEON_AUTH_COOKIE_SECRET", randomUUID());
});
afterEach(() => {
	vi.clearAllMocks();
	vi.unstubAllEnvs();
});
test("synthetic session only grants the pinned identity and requests fresh session checks", async () => {
	synthetic.getSession
		.mockResolvedValueOnce({ data: { user: { id } } })
		.mockResolvedValueOnce({ data: { user: { id: randomUUID() } } })
		.mockResolvedValueOnce({ error: true });
	expect(await sessionOwner()).toBe(id);
	expect(synthetic.getSession).toHaveBeenCalledWith({
		query: { disableCookieCache: "true" },
	});
	expect(await sessionOwner()).toBeNull();
	expect(await sessionOwner()).toBeNull();
});
test("synthetic sign-in is redacted, denies a different ID and disallows non-Neon hosts", async () => {
	synthetic.signIn.email
		.mockResolvedValueOnce({ data: { user: { id } } })
		.mockResolvedValueOnce({ data: { user: { id: randomUUID() } } })
		.mockRejectedValueOnce(Error("private"));
	expect((await login(request())).status).toBe(204);
	expect((await login(request())).status).toBe(401);
	expect(synthetic.signOut).toHaveBeenCalledOnce();
	const failure = await login(request());
	expect(failure.status).toBe(401);
	expect(await failure.text()).toBe("");
	vi.stubEnv("NEON_AUTH_BASE_URL", "https://evil.example");
	expect((await login(request())).status).toBe(503);
});
test("local logout still clears session cookies if synthetic provider fails", async () => {
	synthetic.signOut.mockRejectedValueOnce(Error("private"));
	const response = await logout(request());
	expect(response.headers.get("location")).toBe("/?logout=local");
	expect(synthetic.delete).toHaveBeenCalledWith("health-os.local-session");
	expect(synthetic.set).toHaveBeenCalledWith(
		"__Secure-neon-auth.session_token",
		"",
		expect.objectContaining({ secure: true, httpOnly: true, maxAge: 0 }),
	);
});

test("development accepts the current loopback port and HTTPS LAN origin, and rejects cross-site requests", async () => {
	const { trustedRequest } = await import("../src/server/security.ts");
	const { localSessionAllowed } = await import("../src/server/local-origin.ts");
	vi.stubEnv("NODE_ENV", "development");
	const req = (url: string, origin: string) =>
		new Request(url, { headers: { origin } });
	const local = req("http://localhost:3001", "http://localhost:3001");
	const lan = req("https://192.168.1.10:3001", "https://192.168.1.10:3001");
	expect(trustedRequest(local)).toBe(true);
	expect(localSessionAllowed(local)).toBe(true);
	expect(trustedRequest(lan)).toBe(true);
	expect(localSessionAllowed(lan)).toBe(false);
	expect(
		trustedRequest(req("http://192.168.1.10:3001", "http://192.168.1.10:3001")),
	).toBe(false);
	expect(
		trustedRequest(req("http://localhost:3001", "http://localhost:3000")),
	).toBe(false);
});

test("loopback HTTP development sign-in sets an HttpOnly compatibility cookie", async () => {
	vi.stubEnv("NODE_ENV", "development");
	synthetic.signIn.email.mockResolvedValueOnce({ data: { user: { id } } });
	synthetic.get.mockReturnValueOnce({ value: "synthetic-session" });
	const target = "http://localhost:3001";
	const response = await login(
		new Request(target, {
			method: "POST",
			headers: { origin: target, "content-type": "application/json" },
			body: JSON.stringify({
				email: "synthetic@example.invalid",
				password: "synthetic-only",
			}),
		}),
	);
	expect(response.status).toBe(204);
	expect(synthetic.set).toHaveBeenCalledWith(
		"health-os.local-session",
		"synthetic-session",
		expect.objectContaining({ httpOnly: true, sameSite: "strict", path: "/" }),
	);
});
