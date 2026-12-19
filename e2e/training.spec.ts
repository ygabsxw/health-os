import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test.use({ serviceWorkers: "block" });
test("training records, templates, editing and Apple reconciliation work in a browser", async ({
	page,
}) => {
	const result = await build({
		configFile: false,
		envDir: false,
		publicDir: false,
		logLevel: "error",
		resolve: { alias: { "@": resolve("src") } },
		define: { "process.env.NODE_ENV": JSON.stringify("production") },
		build: {
			write: false,
			lib: {
				entry: resolve("e2e/training-fixture.tsx"),
				name: "TrainingPreview",
				formats: ["iife"],
			},
		},
	});
	const output = Array.isArray(result) ? result[0] : result;
	if (!output || !("output" in output)) throw Error();
	const methods: string[] = [];
	await page.route("**/api/workouts", (route) => {
		methods.push(route.request().method());
		return route.fulfill({
			json: {
				ready: true,
				canSave: false,
				extended: true,
				items: [],
				originals: {},
				templates: [],
				imports: [],
				links: {},
			},
		});
	});
	await page.route("**/training-fixture", (route) =>
		route.fulfill({
			contentType: "text/html",
			body: "<!doctype html><div id=fixture></div>",
		}),
	);
	await page.goto("/training-fixture");
	await page.addScriptTag({ content: output.output[0].code });
	const form = page.locator("#workout-form");
	await form.locator("[name=start]").fill("2026-01-01T08:00");
	await form.locator("[name=minutes]").fill("45");
	await form.getByLabel("Exercício").fill("Supino");
	for (const section of ["Mapa muscular", "Calendário"]) {
		await page.getByRole("button", { name: section, exact: true }).click();
		await expect(form).toBeHidden();
	}
	await page.getByRole("button", { name: "Registrar", exact: true }).click();
	await expect(form.getByLabel("Exercício")).toHaveValue("Supino");
	await form.getByLabel("Repetições", { exact: true }).fill("6");
	await form.getByLabel("Carga (kg)").fill("60");
	await form.getByLabel("Músculo primário").selectOption("chest");
	await form.getByRole("button", { name: "Registrar nesta aba" }).click();
	await expect(page.getByText("Treino registrado nesta aba.")).toBeVisible();
	await page.getByText("Templates de treino", { exact: true }).click();
	await page
		.getByRole("combobox", { name: "Sessão", exact: true })
		.selectOption({ index: 1 });
	await page.getByLabel("Nome do template").fill("A");
	await page.getByRole("button", { name: "Salvar template" }).click();
	await page.getByRole("button", { name: "Usar A", exact: true }).click();
	await expect(form.getByLabel("Exercício")).toHaveValue("Supino");
	await page.getByRole("button", { name: "Histórico", exact: true }).click();
	await page
		.locator("summary")
		.filter({ hasText: /Musculação · .*45 min/ })
		.click();
	await page.getByRole("button", { name: "Editar sessão" }).click();
	await form.getByLabel("Carga (kg)").fill("65");
	await form.getByRole("button", { name: "Registrar nesta aba" }).click();
	await page.getByRole("button", { name: "Histórico", exact: true }).click();
	await page.getByText("Recordes de musculação", { exact: true }).click();
	await expect(page.getByRole("cell", { name: "65 kg" })).toBeVisible();
	await page
		.getByRole("button", { name: "Vincular fontes", exact: true })
		.click();
	await page
		.getByText("Reconciliar com Garmin e Apple Saúde", { exact: true })
		.click();
	await page.locator("input[type=file]").setInputFiles({
		name: "export.xml",
		mimeType: "application/xml",
		buffer: Buffer.from(
			'<HealthData><Workout workoutActivityType="HKWorkoutActivityTypeTraditionalStrengthTraining" startDate="2026-01-01 08:00:00 -0300" endDate="2026-01-01 08:45:00 -0300"/></HealthData>',
		),
	});
	await expect(page.getByText(/1 atividade importada/)).toBeVisible();
	await page
		.getByLabel(/Sessão para Treino de força/)
		.selectOption({ index: 1 });
	await page.getByRole("button", { name: "Confirmar vínculo" }).click();
	await page
		.getByRole("button", { name: "Mostrar vínculos concluídos" })
		.click();
	await page.getByRole("button", { name: "Desfazer vínculo" }).click();
	await expect(
		page.getByRole("button", { name: "Confirmar vínculo" }),
	).toBeVisible();
	await page.setViewportSize({ width: 390, height: 844 });
	const xml = `<HealthData>${Array.from({ length: 51 }, (_, index) => `<Workout startDate="2025-03-01T00:${String(index).padStart(2, "0")}:00Z" endDate="2025-03-01T01:00:00Z"/>`).join("")}</HealthData>`;
	const file = {
		name: "export.xml",
		mimeType: "application/xml",
		buffer: Buffer.from(xml),
	};
	await page.locator("input[type=file]").setInputFiles(file);
	await expect(page.getByText("51 atividades importadas.")).toBeVisible();
	await page.getByRole("button", { name: "Próximas", exact: true }).click();
	await expect(page.getByText("11–20 de 52")).toBeVisible();
	await page.locator("input[type=file]").setInputFiles(file);
	await expect(
		page.getByText("Nenhuma atividade nova encontrada."),
	).toBeVisible();
	expect(methods).toEqual(["GET"]);
});
