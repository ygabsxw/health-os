import { expect, test } from "@playwright/test";

test("anonymous requests cannot access data or trigger sync", async ({
	request,
}) => {
	for (const path of ["/api/ingest/apple-health", "/api/sync/garmin"]) {
		const resp = await request.post(path, { data: {} });
		expect(resp.status()).toBe(401);
		expect(resp.headers()["cache-control"]).toContain("no-store");
	}
	const res = await request.get("/api/sync/status", {
		headers: { cookie: "__Secure-neon-auth.session_token=synthetic" },
	});
	expect(res.status()).toBe(401);
	expect(await res.json()).toEqual({ error: "unauthorized" });
	expect((await request.post("/api/auth/sign-up/email")).status()).toBe(404);
	for (const path of ["/api/auth/login", "/api/auth/logout"]) {
		expect(
			(
				await request.post(path, {
					headers: { origin: "https://evil.example" },
				})
			).status(),
		).toBe(403);
	}
});
test("private login screen works without credentials on phone and desktop", async ({
	page,
}) => {
	for (const width of [390, 1440]) {
		await page.setViewportSize({ width, height: 844 });
		const response = await page.goto("/");
		expect(response?.headers()["content-security-policy"]).toContain(
			"frame-ancestors 'none'",
		);
		expect(response?.headers()["cache-control"]).toContain("no-store");
		await expect(page.getByRole("heading", { name: "Entrar" })).toBeVisible();
		await expect(page.getByRole("button", { name: "Entrar" })).toBeDisabled();
		await expect(page.getByText("Sincronização", { exact: true })).toHaveCount(
			0,
		);
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth),
		).toBeLessThanOrEqual(width);
	}
});

test("Lab, preferences, computation and metrics require a private session", async ({
	request,
}) => {
	const lab = await request.get("/lab", { maxRedirects: 0 });
	expect(lab.status()).toBe(307);
	for (const path of [
		"/api/algorithms/selection",
		"/api/algorithms/recompute",
	]) {
		expect((await request.post(path, { data: {} })).status()).toBe(401);
	}
	expect((await request.get("/api/metrics")).status()).toBe(401);
});

test("training page and API require the owner session", async ({ request }) => {
	expect((await request.get("/treinos", { maxRedirects: 0 })).status()).toBe(
		307,
	);
	expect((await request.get("/api/workouts")).status()).toBe(401);
	expect((await request.post("/api/workouts", { data: {} })).status()).toBe(
		401,
	);
});
