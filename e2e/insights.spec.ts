import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test.use({ serviceWorkers: "block" });
test("private insights shows temporary notes and what is missing from a report", async ({
	page,
	request,
}) => {
	expect((await request.get("/insights", { maxRedirects: 0 })).status()).toBe(
		307,
	);
	expect((await request.get("/api/insights")).status()).toBe(401);
	const bundled = await build({
		configFile: false,
		envDir: false,
		publicDir: false,
		logLevel: "error",
		resolve: { alias: { "@": resolve("src") } },
		define: { "process.env.NODE_ENV": JSON.stringify("production") },
		build: {
			write: false,
			lib: {
				entry: resolve("e2e/insights-fixture.tsx"),
				name: "InsightsPreview",
				formats: ["iife"],
			},
		},
	});
	const output = Array.isArray(bundled) ? bundled[0] : bundled;
	if (!output || !("output" in output)) throw Error();
	const methods: string[] = [];
	await page.route("**/api/insights?*", (route) => {
		methods.push(route.request().method());
		return route.fulfill({
			json: {
				today: "2026-12-17",
				end: "2026-12-17",
				days: 7,
				ready: false,
				canSave: false,
				entries: [],
			},
		});
	});
	await page.route("**/insights-fixture", (route) =>
		route.fulfill({
			contentType: "text/html",
			body: "<!doctype html><div id=fixture></div>",
		}),
	);
	await page.goto("/insights-fixture");
	await page.addScriptTag({ content: output.output[0].code });
	await page.getByLabel("Como foi o dia?").fill("Nota sintética");
	await page.getByLabel("Cafeína registrada (mg)").fill("0");
	await page.getByLabel("Confirmei um dia sem treino").check();
	await page.getByRole("button", { name: "Salvar diário" }).click();
	await expect(page.getByRole("status")).toHaveText(
		"Anotação guardada nesta aba.",
	);
	await page
		.getByText("2026-12-17 · 0 treinos · alimentação sem registro", {
			exact: true,
		})
		.click();
	await expect(page.locator(".diary-text")).toHaveText("Nota sintética");
	await page.getByRole("button", { name: "Relatório", exact: true }).click();
	const row = page.getByRole("row", { name: /Treinos por dia com registro/ });
	await expect(row.getByText("0 · 1/7 dias", { exact: true })).toBeVisible();
	await expect(row.getByText("— · 0/7 dias", { exact: true })).toBeVisible();
	const download = page.waitForEvent("download");
	await page.getByRole("button", { name: "Baixar CSV do período" }).click();
	expect((await download).suggestedFilename()).toBe("health-os-relatorio.csv");
	await page.getByRole("button", { name: "Insights", exact: true }).click();
	await expect(
		page.getByText("0 pares observados · Sem estimativa"),
	).toHaveCount(2);
	expect(methods).toEqual(["GET"]);
});
