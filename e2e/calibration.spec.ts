import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { build } from "vite";
import { shift } from "../src/engines/contracts.ts";

test.use({ serviceWorkers: "block" });
test("calibration evaluates history and requires approval before estimating energy", async ({
	page,
	request,
}) => {
	expect(
		(await request.get("/lab/calibracao", { maxRedirects: 0 })).status(),
	).toBe(307);
	const bundle = await build({
		configFile: false,
		envDir: false,
		publicDir: false,
		logLevel: "error",
		resolve: { alias: { "@": resolve("src") } },
		define: { "process.env.NODE_ENV": JSON.stringify("production") },
		build: {
			write: false,
			lib: {
				entry: resolve("e2e/calibration-fixture.tsx"),
				name: "CalibrationPreview",
				formats: ["iife"],
			},
		},
	});
	const output = Array.isArray(bundle) ? bundle[0] : bundle;
	if (!output || !("output" in output)) throw Error();
	await page.route("**/api/insights?days=30", (route) =>
		route.fulfill({
			json: {
				entries: Array.from({ length: 60 }, (_, i) => ({
					day: shift("2026-12-17", i - 60),
					sleepMinutes: 300 + (i % 5) * 45,
					energy: 2 + ((i + 4) % 5) * 1.5,
				})),
			},
		}),
	);
	await page.route("**/calibration-fixture", (route) =>
		route.fulfill({
			contentType: "text/html",
			body: "<!doctype html><div id=fixture></div>",
		}),
	);
	await page.goto("/calibration-fixture");
	await page.addScriptTag({ content: output.output[0].code });
	const approval = page.getByRole("button", {
		name: "Aprovar versão para o laboratório",
	});
	await expect(approval).toBeDisabled();
	await page
		.getByRole("button", { name: "Carregar até 60 dias da conta" })
		.click();
	await expect(approval).toBeEnabled();
	await approval.click();
	await page.getByLabel("Sono observado (minutos)").fill("390");
	await expect(
		page.getByText(/Estimativa de energia percebida .*10/),
	).toBeVisible();
	await page
		.getByRole("button", { name: "Medidas e exames", exact: true })
		.click();
	await page.getByLabel(/Valor/).fill("70");
	await page.getByLabel("Fonte ou método").fill("Balança sintética");
	await page.getByRole("button", { name: "Registrar medida" }).click();
	await expect(page.getByText("Peso · 70 kg", { exact: true })).toBeVisible();
	await page
		.getByRole("button", { name: "Experimento A/B", exact: true })
		.click();
	await page.getByLabel("Título").fill("Plano sintético");
	await page.getByLabel("Condição A").fill("Rotina A");
	await page.getByLabel("Condição B").fill("Rotina B");
	await page.getByLabel(/Desfecho/).fill("Energia");
	await page
		.getByRole("button", { name: "Sortear sequência e iniciar plano" })
		.click();
	await expect(
		page.getByText("Plano sintético", { exact: true }),
	).toBeVisible();
	await expect(page.getByRole("row")).toHaveCount(9);
});
