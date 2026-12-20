import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test("PWA caches only public files and falls back to an offline page", async ({
	page,
	context,
	request,
}) => {
	expect((await request.get("/api/dashboard")).status()).toBe(401);
	expect((await request.post("/api/checkin", { data: {} })).status()).toBe(401);
	const manifest = await (await request.get("/manifest.webmanifest")).json();
	expect(manifest.display).toBe("standalone");
	for (const icon of manifest.icons)
		expect((await request.get(icon.src)).ok()).toBeTruthy();
	await page.goto("/");
	await page.evaluate(async () => {
		await navigator.serviceWorker.ready;
	});
	await page.reload();
	const files = await page.evaluate(async () => {
		await fetch("/api/dashboard");
		const publicCaches = (await caches.keys()).filter((name) =>
			name.startsWith("health-os-public-"),
		);
		if (publicCaches.length !== 1 || !publicCaches[0])
			throw Error("Expected exactly one active public cache");
		const cache = await caches.open(publicCaches[0]);
		return (await cache.keys()).map((r) => new URL(r.url).pathname).sort();
	});
	expect(files).toEqual([
		"/health-180.png",
		"/health-192.png",
		"/health-512.png",
		"/health.svg",
		"/landscape.svg",
		"/offline.css",
		"/offline.html",
	]);
	await context.setOffline(true);
	await page.goto("/lab");
	await expect(
		page.getByRole("heading", { name: "Sem conexão" }),
	).toBeVisible();
});

test.describe("isolated synthetic dashboard", () => {
	test.use({ serviceWorkers: "block", colorScheme: "dark" });
	let code: string;
	test.beforeAll(async () => {
		const bundle = await build({
			configFile: false,
			envDir: false,
			publicDir: false,
			logLevel: "error",
			resolve: {
				alias: {
					"@": resolve("src"),
					"next/link": resolve("e2e/link-fixture.tsx"),
				},
			},
			define: { "process.env.NODE_ENV": JSON.stringify("production") },
			build: {
				write: false,
				lib: {
					entry: resolve("e2e/fixture.tsx"),
					name: "Preview",
					formats: ["iife"],
				},
			},
		});
		const output = Array.isArray(bundle) ? bundle[0] : bundle;
		if (!output || !("output" in output)) throw Error();
		code = output.output[0].code;
	});
	for (const width of [390, 1440]) {
		test(`demo at ${width}px has isolated navigation and check-in`, async ({
			page,
		}, info) => {
			await page.setViewportSize({ width, height: 900 });
			await page.goto("/");
			const styles = await page
				.locator('link[rel="stylesheet"]')
				.evaluateAll((nodes) => nodes.map((n) => n.outerHTML).join(""));
			await page.route("**/fixture", (route) =>
				route.fulfill({
					contentType: "text/html",
					body: `<!doctype html><html lang="pt-BR"><meta charset="utf-8">${styles}<div id="fixture"></div></html>`,
				}),
			);
			await page.route("**/api/dashboard", (route) =>
				route.fulfill({ status: 503 }),
			);
			await page.route("**/api/ai/briefing", (route) =>
				route.fulfill({ status: 503 }),
			);
			await page.goto("/fixture");
			await page.addScriptTag({ content: code });
			await expect(page.getByRole("alert")).toBeVisible();
			const network: string[] = [];
			page.on("request", (r) => network.push(r.method()));
			await page.getByRole("button", { name: "Demonstração" }).click();
			await expect(page.locator(".metric")).toHaveCount(3);
			const battery = page.getByRole("img", {
				name: /Energia ao longo do dia/,
			});
			await expect(battery).toBeVisible();
			expect((await battery.boundingBox())?.width).toBeGreaterThan(80);
			await expect(page.locator(".sample")).toContainText("Dados sintéticos");
			await page.screenshot({ path: info.outputPath("synthetic.png") });
			const fits = async () =>
				expect(
					await page.evaluate(() => document.documentElement.scrollWidth),
				).toBeLessThanOrEqual(width);
			await fits();
			if (width === 390) {
				await page
					.getByRole("button", { name: "Registrar", exact: true })
					.click();
				const sheet = page.getByRole("dialog", { name: "Novo registro" });
				await expect(sheet.getByRole("link")).toHaveCount(6);
				await expect(
					sheet.getByRole("link", { name: "Refeição" }),
				).toHaveAttribute("href", "/nutricao#meal-form");
				await sheet
					.getByRole("button", { name: "Fechar", exact: true })
					.click();
				await expect(sheet).toBeHidden();
				await page.getByRole("button", { name: "Mais", exact: true }).click();
				const nav = page.getByRole("dialog", { name: "Mais áreas" });
				await expect(nav.getByRole("link", { name: "Energia" })).toBeVisible();
				await nav.getByRole("button", { name: "Fechar menu" }).click();
				await expect(nav).toBeHidden();
			}
			await page.getByRole("button", { name: "Fazer check-in" }).click();
			const submit = page.getByRole("button", { name: "Simular check-in" });
			await expect(submit).toBeDisabled();
			for (const name of ["energy", "fatigue", "stress", "soreness"])
				await page.locator(`input[name=${name}][value="0"]`).check();
			await fits();
			await submit.click();
			await expect(page.getByText("Check-in simulado.")).toBeVisible();
			await page
				.getByRole("button", { name: "Histórico", exact: true })
				.click();
			await page.getByLabel("Período do histórico").selectOption("30");
			await expect(page.locator("button.record")).toHaveCount(30);
			await fits();
			await page.locator("button.record").nth(1).click();
			await expect(page.getByText("Resumo do dia")).toBeVisible();
			await page.locator("button.metric.sleep").click();
			await expect(page.getByText("Estágios estimados")).toBeVisible();
			await fits();
			await page.getByRole("button", { name: "Fontes", exact: true }).click();
			await expect(
				page.getByText("Apple Saúde", { exact: true }),
			).toBeVisible();
			await fits();
			expect(network).toEqual([]);
		});
	}
});
