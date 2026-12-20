import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { build } from "vite";
import { command, type Draft } from "../src/validation/training";

test.use({ serviceWorkers: "block" });
async function trainingScript() {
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
	return output.output[0].code;
}
test("training records, templates, editing and Apple reconciliation work in a browser", async ({
	page,
}) => {
	const script = await trainingScript();
	const methods: string[] = [];
	const videoRequests: string[] = [];
	let rejectVideo = false;
	await page.route("**/exercises/videos/*.mp4", (route) => {
		videoRequests.push(new URL(route.request().url()).pathname);
		return rejectVideo ? route.abort() : route.continue();
	});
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
			body: "<!doctype html><main class=lab><section class=workspace><h1>Treinos</h1><div id=fixture style=display:contents></div></section></main>",
		}),
	);
	await page.goto("/training-fixture");
	await page.addStyleTag({
		content: (
			await Promise.all(
				[
					"src/app/style.css",
					"src/app/interface.css",
					"src/app/studio.css",
					"src/app/experience.css",
					"src/app/lab/lab.css",
					"src/app/treinos/training.css",
				].map(async (file) => await readFile(file, "utf8")),
			)
		).join("\n"),
	});
	await page.addScriptTag({ content: script });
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
	await form.getByText("Detalhes da série 1").click();
	await form.getByLabel("Músculo primário").selectOption("chest");
	await form.getByRole("button", { name: "Registrar nesta aba" }).click();
	await expect(page.getByText("Treino registrado nesta aba.")).toBeVisible();
	await page.getByRole("button", { name: "Fichas", exact: true }).click();
	await page
		.getByText("Criar a partir de uma sessão e organizar fichas", {
			exact: true,
		})
		.click();
	await page
		.getByRole("combobox", { name: "Sessão", exact: true })
		.selectOption({ index: 1 });
	await page.getByLabel("Nome da nova ficha").fill("A");
	await page.getByRole("button", { name: "Criar ficha da sessão" }).click();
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
	await expect(page.locator("details#vinculos")).toHaveAttribute("open", "");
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
	await page.getByRole("button", { name: "Fichas", exact: true }).click();
	await page.getByRole("button", { name: "+ Nova ficha" }).click();
	const editor = page.locator(".routineBuilder");
	await editor.getByLabel("Nome da ficha").fill("Peito");
	await editor
		.getByLabel("Exercício", { exact: true })
		.fill("Supino com halteres");
	await editor.getByLabel("Repetições", { exact: true }).fill("10");
	await editor.getByLabel("Carga (kg)").fill("20");
	await editor.getByText("+ Adicionar série").click();
	await expect(editor.getByLabel("Carga (kg)").last()).toHaveValue("20");
	await editor.getByText("+ Adicionar exercício").click();
	await editor.getByLabel("Buscar exercício").fill("goblet halteres");
	await expect(
		editor.getByRole("button", { name: /Agachamento goblet.*Vídeo/ }),
	).toBeVisible();
	await editor.getByLabel("Buscar exercício").fill("crucifixo polia");
	await expect(
		editor.getByRole("button", { name: /Crucifixo na polia.*Fotos/ }),
	).toBeVisible();
	await editor.getByLabel("Buscar exercício").fill("crucifixo");
	await editor.getByRole("button", { name: /Crucifixo com halteres/ }).click();
	await editor.getByLabel("Repetições", { exact: true }).last().fill("12");
	await editor.getByLabel("Carga (kg)").last().fill("8");
	await editor.getByText("Salvar ficha").click();
	const shelf = page
		.locator(".routineShelf article")
		.filter({ has: page.getByRole("heading", { name: "Peito", exact: true }) });
	await expect(shelf.getByText("2 exercícios · 3 séries")).toBeVisible();
	await expect(shelf.locator("video")).toHaveCount(0);
	expect(videoRequests).toEqual([]);
	const press = shelf.locator(".motion").first();
	await press.locator("summary").click();
	const clip = press.locator("video");
	await clip.evaluate(async (node: HTMLVideoElement) => node.play());
	await expect
		.poll(() => clip.evaluate((node: HTMLVideoElement) => node.currentTime))
		.toBeGreaterThan(0);
	expect([...new Set(videoRequests)]).toEqual([
		"/exercises/videos/dumbbell-bench-press.mp4",
	]);
	if (process.env.HEALTH_PREVIEW)
		await shelf.screenshot({ path: "/tmp/hos-ficha.png" });
	await press.locator("summary").click();
	await expect(clip).toHaveCount(0);
	await shelf.locator(".motion summary").last().click();
	const photos = shelf.locator(".motion[open] img");
	await photos.first().scrollIntoViewIfNeeded();
	await expect
		.poll(() =>
			photos.evaluateAll(
				(nodes) =>
					nodes.filter(
						(n) => n instanceof HTMLImageElement && n.naturalWidth > 0,
					).length,
			),
		)
		.toBe(2);
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth),
	).toBeLessThanOrEqual(390);
	await shelf.getByText("Iniciar treino").click();
	await expect(form.getByText("Pausar")).toBeVisible();
	rejectVideo = true;
	const trainingGuide = form.locator(".motion").first();
	await trainingGuide.locator("summary").click();
	await expect(trainingGuide.locator("img")).toHaveCount(2);
	await trainingGuide.locator("summary").click();
	await form
		.getByRole("checkbox", { name: /Concluir série 1 de Supino/ })
		.check();
	await expect(form.getByText("1 de 3 séries feitas")).toBeVisible();
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth),
	).toBeLessThanOrEqual(390);
	await expect(page.getByRole("timer")).toBeVisible();
	await page.getByText("Pular", { exact: true }).click();
	await expect(page.getByRole("timer")).toBeHidden();
	if (process.env.HEALTH_PREVIEW)
		await form.locator(".liftEditor").screenshot({ path: "/tmp/hos-sets.png" });
	await form.getByRole("button", { name: /Próximo · Crucifixo/ }).click();
	await expect(
		form.getByRole("heading", { name: "Crucifixo com halteres" }),
	).toBeVisible();
	await form.getByRole("button", { name: "Opções do treino" }).click();
	await form.getByText("Parar cronômetro").click();
	await form.locator("[name=start]").fill("2026-01-01T12:00");
	await form.getByRole("button", { name: "Registrar nesta aba" }).click();
	await expect(
		page.getByText("1 série de trabalho · 200 kg × reps"),
	).toBeVisible();
	expect(methods).toEqual(["GET"]);
});

test("guided session restores completed sets, active exercise and pause after reload", async ({
	page,
}) => {
	const script = await trainingScript();
	await page.setViewportSize({ width: 390, height: 844 });
	let draft: Draft | null = null;
	const sets = ["Supino com halteres", "Remada"].map((exercise) => ({
		exercise,
		reps: 8,
		kg: 15,
		muscle: "chest",
	}));
	await page.route("**/api/workouts", (route) => {
		const request = route.request();
		if (request.method() === "PATCH") {
			const update = command.parse(request.postDataJSON());
			if (update.category !== "draft") throw Error("Unexpected update");
			draft = update.value.data;
			return route.fulfill({ json: { ok: true } });
		}
		return route.fulfill({
			json: {
				ready: true,
				canSave: true,
				planning: true,
				extended: true,
				draft,
				templates: [
					{
						key: "one",
						name: "Teste",
						workout: { kind: "strength", sets, minutes: 30 },
					},
				],
				items: [],
				originals: {},
				links: {},
				imports: [],
			},
		});
	});
	await page.route("**/training-fixture", (route) =>
		route.fulfill({
			contentType: "text/html",
			body: "<!doctype html><div id=fixture></div>",
		}),
	);
	await page.goto("/training-fixture#fichas");
	await page.addScriptTag({ content: script });
	await page.getByText("Iniciar treino", { exact: true }).click();
	const form = page.locator("#workout-form");
	await form.getByLabel("Carga (kg)").first().fill("17");
	await form.getByLabel("Concluir série 1 de Supino com halteres").check();
	await page.getByText("+15 s", { exact: true }).click();
	await form.locator(".nextLift").click();
	await form.getByText("Pausar", { exact: true }).click();
	await expect(form.getByText("Progresso salvo")).toBeVisible();
	await page.reload();
	await page.addScriptTag({ content: script });
	await page.getByRole("button", { name: /Retomar treino/ }).click();
	await expect(form.getByText("Continuar", { exact: true })).toBeVisible();
	await expect(form.locator(".exerciseTitle:visible")).toContainText("Remada");
	await expect(page.getByRole("timer")).toBeVisible();
	await form.locator(".exerciseQueue button").first().click();
	await expect(
		form.getByLabel("Concluir série 1 de Supino com halteres"),
	).toBeChecked();
	await expect(form.getByLabel("Carga (kg)").first()).toHaveValue("17");
	await expect(form.locator(".setPlan:visible")).toContainText("8 × 15 kg");
	await page.goto("/training-fixture#retomar");
	await page.reload();
	await page.addScriptTag({ content: script });
	await expect(form.getByText("Continuar", { exact: true })).toBeVisible();
});
