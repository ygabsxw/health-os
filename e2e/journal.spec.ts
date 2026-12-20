import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test("journal handles missing check-in fields, custom habits and edits on mobile", async ({
	page,
}) => {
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
				entry: resolve("e2e/journal-fixture.tsx"),
				name: "JournalPreview",
				formats: ["iife"],
			},
		},
	});
	const output = Array.isArray(bundled) ? bundled[0] : bundled;
	if (!output || !("output" in output)) throw Error();
	await page.route("**/api/journal?*", (route) =>
		route.fulfill({
			json: { entries: [], links: [], outcomes: {}, canSave: false },
		}),
	);
	await page.route("**/journal-fixture", (route) =>
		route.fulfill({
			contentType: "text/html",
			body: "<!doctype html><div id=fixture></div>",
		}),
	);
	await page.goto("http://localhost/journal-fixture");
	await page.addStyleTag({
		content:
			(await readFile("src/app/style.css", "utf8")) +
			(await readFile("src/app/interface.css", "utf8")) +
			(await readFile("src/app/experience.css", "utf8")) +
			(await readFile("src/app/journal/journal.css", "utf8")),
	});
	await page.addScriptTag({ content: output.output[0].code });
	await page.getByText("Como você está?").waitFor();
	for (const width of [1440, 390]) {
		await page.setViewportSize({ width, height: 844 });
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth),
		).toBeLessThanOrEqual(width);
		if (process.env.JOURNAL_PREVIEW)
			await page.screenshot({ path: `/tmp/journal-${width}.png` });
	}
	await page.getByRole("button", { name: "Manhã" }).click();
	await page.getByRole("button", { name: "Humor 8 de 10" }).click();
	await expect(page.getByLabel("Nota de humor")).toHaveValue("8");
	await page
		.getByRole("combobox", { name: "Energia", exact: true })
		.selectOption("0");
	await page.getByRole("button", { name: "Salvar check-in" }).click();
	await expect(page.getByText("Manhã · Energia 0")).toBeVisible();
	await page.getByRole("button", { name: "Editar", exact: true }).click();
	await page
		.getByRole("combobox", { name: "Energia", exact: true })
		.selectOption("8");
	await page.getByRole("button", { name: "Salvar check-in" }).click();
	await expect(page.getByText("Manhã · Energia 8")).toBeVisible();
	await page.getByRole("button", { name: "+ Novo hábito" }).click();
	await page.getByLabel("Nome do hábito").fill("Leitura");
	await page
		.getByRole("combobox", { name: "Resposta", exact: true })
		.selectOption("duration");
	await page.getByRole("button", { name: "Salvar hábito" }).click();
	await page.getByRole("button", { name: "Registrar Leitura" }).click();
	await page.getByLabel("Duração em minutos").fill("27");
	await page.getByRole("button", { name: "Salvar registro" }).click();
	await expect(page.getByText("Leitura · 27 min")).toBeVisible();
});
