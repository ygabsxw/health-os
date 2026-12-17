import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test.use({ serviceWorkers: "block" });
test("nutrition is private, and manual registration calculates a meal in the browser", async ({
	page,
	request,
}) => {
	expect((await request.get("/nutricao", { maxRedirects: 0 })).status()).toBe(
		307,
	);
	expect((await request.get("/api/nutrition")).status()).toBe(401);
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
				entry: resolve("e2e/nutrition-fixture.tsx"),
				name: "NutritionPreview",
				formats: ["iife"],
			},
		},
	});
	const output = Array.isArray(bundled) ? bundled[0] : bundled;
	if (!output || !("output" in output)) throw Error();
	const methods: string[] = [];
	await page.route("**/api/nutrition?*", (route) => {
		methods.push(route.request().method());
		return route.fulfill({
			json: {
				today: "2026-12-17",
				ready: false,
				canSave: false,
				foods: [],
				meals: [],
			},
		});
	});
	await page.route("**/nutrition-fixture", (route) =>
		route.fulfill({
			contentType: "text/html",
			body: "<!doctype html><div id=fixture></div>",
		}),
	);
	await page.goto("/nutrition-fixture");
	await page.addScriptTag({ content: output.output[0].code });
	await page.getByRole("button", { name: "Meus alimentos" }).click();
	await page.getByLabel("Nome", { exact: true }).fill("Alimento sintético");
	await page.getByLabel("Fonte do valor").fill("Rótulo sintético");
	await page.getByLabel("Calorias (kcal) por 100 g").fill("200");
	await page.getByLabel("Proteínas (g) por 100 g").fill("10");
	await page
		.getByRole("button", { name: "Cadastrar alimento", exact: true })
		.click();
	await page.getByRole("button", { name: "Diário", exact: true }).click();
	await page.getByLabel("Nome da refeição").fill("Almoço");
	await page
		.getByRole("combobox", { name: "Alimento", exact: true })
		.selectOption({ label: "Alimento sintético" });
	await page.getByLabel("Porção (g)").fill("75");
	await page.getByRole("button", { name: "Registrar refeição" }).click();
	const totals = page.getByRole("region", { name: "Totais do dia" });
	await expect(totals.getByText("150 kcal")).toBeVisible();
	await expect(totals.getByText("7,5 g")).toBeVisible();
	await page.getByRole("button", { name: "Receitas", exact: true }).click();
	await page.getByLabel("Nome da receita").fill("Receita sintética");
	await page.getByLabel("Rendimento em porções").fill("4");
	await page
		.getByRole("combobox", { name: "Alimento", exact: true })
		.selectOption({ label: "Alimento sintético" });
	await page.getByLabel("Porção (g)").fill("200");
	await page.getByRole("button", { name: "Salvar receita" }).click();
	await page
		.getByText("Receita sintética · 4 porções", { exact: true })
		.click();
	await page.getByLabel("Porções consumidas").fill("2");
	await page.getByRole("button", { name: "Usar na refeição" }).click();
	await expect(page.getByLabel("Porção (g)")).toHaveValue("100");
	await page.getByRole("button", { name: "Registrar refeição" }).click();
	await expect(totals.getByText("350 kcal")).toBeVisible();
	await page
		.getByRole("button", { name: "Água e creatina", exact: true })
		.click();
	await page.getByLabel("Horário no dia selecionado").fill("08:30");
	await page.getByLabel(/^Quantidade/).fill("250");
	await page.getByRole("button", { name: "Registrar consumo" }).click();
	await expect(page.getByText("250 mL", { exact: true })).toBeVisible();
	await page
		.getByRole("button", { name: "Editar lançamento das 08:30" })
		.click();
	await page.getByLabel(/^Quantidade/).fill("300");
	await page.getByRole("button", { name: "Salvar lançamento" }).click();
	await expect(page.getByText("300 mL", { exact: true })).toBeVisible();
	expect(methods).toEqual(["GET"]);
});
