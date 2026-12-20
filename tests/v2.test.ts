import { randomBytes, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, vi } from "vitest";
import { backup, decrypt, restore } from "../scripts/backup.ts";
import { publicFoods } from "../src/data/foods.ts";
import { saveAiConsent } from "../src/db/ai.ts";
import type { Database, Query } from "../src/db/connection.ts";
import { parseMealTranscript } from "../src/engines/nutrition-parser.ts";
import { parseAppleHealthMetricsXml } from "../src/integrations/apple-xml.ts";
import { appleXmlImport } from "../src/server/apple-import.ts";
import { dashboard } from "../src/server/dashboard.ts";
import {
	nutritionBarcode,
	nutritionPhoto,
} from "../src/server/nutrition-multimodal.ts";
import { exportHandler, settingsHandler } from "../src/server/settings.ts";

const origin = "http://localhost:3000";
const today = "2026-12-18";
const now = new Date("2026-12-18T15:00:00Z");

const allMigrations = (await readdir("migrations"))
	.filter((name) => name.endsWith(".sql"))
	.sort();

async function loadSchema(upTo = "999") {
	const files = allMigrations.filter((name) => name <= upTo);
	const parts = await Promise.all(
		files.map((name) => readFile(`migrations/${name}`, "utf8")),
	);
	return parts.join("\n");
}

const fullSchema = await loadSchema("010_settings.sql");
const v8Schema = await loadSchema("009_ai.sql");

function connect(pg: PGlite, admin = false): Database {
	return (id, work) =>
		pg.transaction(async (tx) => {
			if (!admin) await tx.query("SET LOCAL ROLE health_app");
			await tx.query("SELECT set_config('health.owner',$1,true)", [id]);
			const q: Query = async <T>(sql: string, args?: unknown[]) =>
				(await tx.query<T>(sql, args)).rows;
			return work(q);
		});
}

function makeReq(
	method: "GET" | "POST",
	path: string,
	body?: unknown,
	headers?: Record<string, string>,
) {
	return new Request(`${origin}${path}`, {
		method,
		headers: {
			Origin: origin,
			...(body !== undefined ? { "Content-Type": "application/json" } : {}),
			...headers,
		},
		...(body !== undefined ? { body: JSON.stringify(body) } : {}),
	});
}

test("parseMealTranscript parses pt-BR quantities, units and matches catalog", () => {
	const items = parseMealTranscript(
		"150 g arroz branco, 200 g peito de frango, 2 ovos",
		publicFoods,
	);
	expect(items).toHaveLength(3);
	expect(items[0]).toMatchObject({
		grams: 150,
		estimated: false,
		matchedFood: { name: "Arroz branco cozido (grão longo)" },
	});
	expect(items[1]).toMatchObject({
		grams: 200,
		estimated: false,
		matchedFood: { name: "Peito de frango assado (só carne)" },
	});
	expect(items[2]).toMatchObject({
		grams: 100,
		estimated: true,
		matchedFood: { name: "Ovo inteiro cozido" },
	});
});

test("nutritionBarcode and nutritionPhoto enforce auth, consent, redirects and catalog matching", async () => {
	const pg = new PGlite();
	const owner = randomUUID();
	const db = connect(pg);
	try {
		await pg.exec(fullSchema);
		vi.stubEnv("APP_ORIGIN", origin);
		vi.stubEnv("APP_TIMEZONE", "America/Sao_Paulo");
		vi.stubEnv("ENABLE_NEON_DB", "true");
		vi.stubEnv("ALLOW_REMOTE_HEALTH", "true");
		vi.stubEnv("AI_GEMINI_API_KEY", "test-gemini-vision-key");

		// 1. Barcode auth & validation
		expect(
			(
				await nutritionBarcode(
					makeReq("POST", "/api/nutrition/barcode", { code: "7891000100103" }),
					async () => null,
				)
			).status,
		).toBe(401);
		expect(
			(
				await nutritionBarcode(
					makeReq("POST", "/api/nutrition/barcode", { code: "abc" }),
					async () => owner,
				)
			).status,
		).toBe(400);

		const offFetch = vi.fn<typeof fetch>(async () =>
			Response.json({
				status: 1,
				product: {
					product_name: "Iogurte Natural",
					brands: "Marca Teste",
					serving_quantity: 170,
					nutriments: {
						"energy-kcal_100g": 65,
						proteins_100g: 4.5,
						carbohydrates_100g: 5.2,
					},
				},
			}),
		);
		const barcodeRes = await nutritionBarcode(
			makeReq("POST", "/api/nutrition/barcode", { code: "7891000100103" }),
			async () => owner,
			offFetch,
		);
		expect(barcodeRes.status).toBe(200);
		const barcodeBody = await barcodeRes.json();
		expect(barcodeBody).toMatchObject({
			found: true,
			suggestedGrams: 170,
			food: {
				name: "Iogurte Natural (Marca Teste)",
				source: "Open Food Facts · código 7891000100103 · ODbL",
				per100: {
					kcal: 65,
					protein: 4.5,
					fat: null,
					carbs: 5.2,
				},
			},
		});

		const redirectFetch = vi.fn<typeof fetch>(
			async () =>
				new Response(null, {
					status: 302,
					headers: { Location: "https://evil.example" },
				}),
		);
		expect(
			(
				await nutritionBarcode(
					makeReq("POST", "/api/nutrition/barcode", { code: "7891000100103" }),
					async () => owner,
					redirectFetch,
				)
			).status,
		).toBe(503);

		// Photo needs category and provider authorization in addition to per-image confirmation
		const sampleBase64 = Buffer.from(
			"synthetic-jpeg-image-payload-123456",
		).toString("base64");
		vi.stubEnv("AI_GEMINI_API_KEY", "");
		const visionSpy = vi.fn<typeof fetch>();
		const unconfiguredPhoto = await (
			await nutritionPhoto(
				makeReq("POST", "/api/nutrition/photo", {
					mimeType: "image/jpeg",
					imageBase64: sampleBase64,
					consentPhoto: true,
				}),
				db,
				async () => owner,
				now,
				visionSpy,
			)
		).json();
		expect(unconfiguredPhoto).toMatchObject({
			mode: "unavailable",
			reason: "consent_required",
		});
		expect(visionSpy).not.toHaveBeenCalled();

		vi.stubEnv("AI_GEMINI_API_KEY", "test-gemini-vision-key");

		await db(owner, (q) =>
			saveAiConsent(q, owner, {
				previous: 0,
				enabled: true,
				provider: "gemini",
				model: null,
				categories: ["nutrition"],
				dailyLimit: 2,
			}),
		);
		const photo = () =>
			nutritionPhoto(
				makeReq("POST", "/api/nutrition/photo", {
					mimeType: "image/jpeg",
					imageBase64: sampleBase64,
					consentPhoto: true,
				}),
				db,
				async () => owner,
				now,
				visionSpy,
			);
		vi.stubEnv("AI_GEMINI_PRIVATE_CONTRACT", "false");
		expect(await (await photo()).json()).toMatchObject({ mode: "unavailable" });
		expect(visionSpy).not.toHaveBeenCalled();
		vi.stubEnv("AI_GEMINI_PRIVATE_CONTRACT", "true");
		const geminiVision = vi.fn<typeof fetch>(async () =>
			Response.json({
				candidates: [
					{
						content: {
							parts: [
								{
									text: JSON.stringify({
										items: [
											{ name: "Arroz branco", grams: 160 },
											{ name: "Banana", grams: 90 },
										],
									}),
								},
							],
						},
					},
				],
			}),
		);
		const photoRes = await (
			await nutritionPhoto(
				makeReq("POST", "/api/nutrition/photo", {
					mimeType: "image/jpeg",
					imageBase64: sampleBase64,
					consentPhoto: true,
				}),
				db,
				async () => owner,
				now,
				geminiVision,
			)
		).json();
		expect(photoRes.mode).toBe("ai");
		expect(photoRes.candidates[0]).toMatchObject({
			grams: 160,
			matchedFood: { name: "Arroz branco cozido (grão longo)" },
		});
		expect(photoRes.candidates[1]).toMatchObject({
			grams: 90,
			matchedFood: { name: "Banana crua" },
		});
		const audit = await db(owner, (q) =>
			q<{ kind: string; status: string }>(
				"SELECT kind, status FROM health.ai_events WHERE kind='nutrition_photo'",
			),
		);
		expect(audit).toEqual([{ kind: "nutrition_photo", status: "ok" }]);
	} finally {
		vi.unstubAllEnvs();
		await pg.close();
	}
}, 30000);

test("apple XML metrics importer, settings, dashboard maxHr, export and backup v9 work end-to-end", async () => {
	const pg = new PGlite();
	const dest = new PGlite();
	const owner = randomUUID();
	const other = randomUUID();
	const db = connect(pg);

	try {
		await pg.exec(fullSchema);
		vi.stubEnv("APP_ORIGIN", origin);
		vi.stubEnv("APP_TIMEZONE", "America/Sao_Paulo");
		vi.stubEnv("ENABLE_NEON_DB", "true");
		vi.stubEnv("ALLOW_REMOTE_HEALTH", "true");

		// 1. Malicious DTD XML rejected
		const evilXml = `<!DOCTYPE HealthData [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><HealthData></HealthData>`;
		await expect(parseAppleHealthMetricsXml(evilXml)).rejects.toThrow(
			"doctype",
		);

		// 2. Parse all 6 Apple metrics including SpO2 0.97 -> 97%
		const validXml = `<HealthData>
  <Record type="HKQuantityTypeIdentifierHeartRate" sourceName="Apple Watch de Gabriel" startDate="2026-12-17 10:00:00 -0300" endDate="2026-12-17 10:01:00 -0300" value="72"/>
  <Record type="HKQuantityTypeIdentifierRestingHeartRate" sourceName="Apple Watch de Gabriel" startDate="2026-12-17 12:00:00 -0300" endDate="2026-12-17 12:00:00 -0300" value="55"/>
  <Record type="HKQuantityTypeIdentifierHeartRateVariabilitySDNN" sourceName="Apple Watch de Gabriel" startDate="2026-12-17 06:00:00 -0300" endDate="2026-12-17 06:01:00 -0300" value="64.5"/>
  <Record type="HKQuantityTypeIdentifierStepCount" sourceName="Apple Watch de Gabriel" startDate="2026-12-17 14:00:00 -0300" endDate="2026-12-17 14:15:00 -0300" value="1240.4"/>
  <Record type="HKQuantityTypeIdentifierActiveEnergyBurned" sourceName="Apple Watch de Gabriel" startDate="2026-12-17 14:00:00 -0300" endDate="2026-12-17 14:15:00 -0300" value="85.2"/>
  <Record type="HKQuantityTypeIdentifierOxygenSaturation" sourceName="Apple Watch de Gabriel" startDate="2026-12-17 07:00:00 -0300" endDate="2026-12-17 07:00:00 -0300" value="0.97"/>
  <Record type="HKQuantityTypeIdentifierStepCount" sourceName="iPhone" startDate="2026-12-17 15:00:00 -0300" endDate="2026-12-17 15:05:00 -0300" value="200"/>
</HealthData>`;
		const parsed = await parseAppleHealthMetricsXml(validXml, {
			onlyWatch: true,
			nowMs: now.getTime(),
		});
		expect(parsed.records).toHaveLength(6);
		expect(parsed.skipped).toBe(1);
		expect(parsed.countsByMetric).toEqual({
			heartRate: 1,
			restingHeartRate: 1,
			hrvSDNN: 1,
			steps: 1,
			activeEnergy: 1,
			spo2: 1,
			respiration: 0,
			wristTemperature: 0,
			sleepMinutes: 0,
		});
		expect(parsed.records.find((r) => r.metric === "spo2")?.value).toBe(97);
		expect(parsed.records.find((r) => r.metric === "steps")?.value).toBe(1240);

		// Session-authenticated XML import route
		expect(
			(
				await appleXmlImport(
					makeReq("POST", "/api/ingest/apple-health/import", {
						schemaVersion: 1,
						batchId: "xml-test-1",
						records: parsed.records,
					}),
					db,
					async () => null,
				)
			).status,
		).toBe(401);

		const import1 = await (
			await appleXmlImport(
				makeReq("POST", "/api/ingest/apple-health/import", {
					schemaVersion: 1,
					batchId: "xml-test-1",
					records: parsed.records,
				}),
				db,
				async () => owner,
			)
		).json();
		expect(import1).toMatchObject({ accepted: 6, duplicates: 0 });

		// Different batchId, identical externalId -> idempotent duplicates=6
		const import2 = await (
			await appleXmlImport(
				makeReq("POST", "/api/ingest/apple-health/import", {
					schemaVersion: 1,
					batchId: "xml-test-2",
					records: parsed.records,
				}),
				db,
				async () => owner,
			)
		).json();
		expect(import2).toMatchObject({ accepted: 0, duplicates: 6 });

		// 3. Settings & Body Measurements + RLS + Optimistic lock + Dashboard maxHr
		expect(
			(
				await settingsHandler(
					makeReq("GET", "/api/settings"),
					db,
					async () => null,
					now,
				)
			).status,
		).toBe(401);

		const saveSetRes = await settingsHandler(
			makeReq("POST", "/api/settings", {
				kind: "settings",
				previous: 0,
				value: {
					displayName: "Gabriel",
					units: "metric",
					goals: {
						sleepMinutes: 480,
						waterMl: 3000,
						creatineG: 5,
						caloriesKcal: 2600,
						maxHr: 196,
					},
					privacy: { shareDiagnostics: false, discardMealPhotos: true },
				},
			}),
			db,
			async () => owner,
			now,
		);
		expect(saveSetRes.status).toBe(200);
		expect(
			(
				await settingsHandler(
					makeReq("POST", "/api/settings", {
						kind: "settings",
						previous: 0,
						value: {
							displayName: "Stale",
							units: "metric",
							goals: {
								sleepMinutes: 465,
								waterMl: 2500,
								creatineG: 5,
								caloriesKcal: null,
								maxHr: null,
							},
							privacy: { shareDiagnostics: false, discardMealPhotos: true },
						},
					}),
					db,
					async () => owner,
					now,
				)
			).status,
		).toBe(409);

		const measRes = await settingsHandler(
			makeReq("POST", "/api/settings", {
				kind: "measurement",
				id: randomUUID(),
				measuredAt: today,
				weightKg: 78.4,
				bodyFatPct: 14.2,
				waistCm: 81.5,
				note: "Jejum",
			}),
			db,
			async () => owner,
			now,
		);
		expect(measRes.status).toBe(200);

		// Cross-owner RLS check + secret token digest exclusion
		await connect(pg, true)(owner, async (q) => {
			await q(
				`INSERT INTO health.tokens(owner_id, scope, digest, expires_at)
 VALUES($1, 'apple', $2, now() + interval '30 days')`,
				[owner, "b".repeat(64)],
			);
		});
		const ownerGet = await (
			await settingsHandler(
				makeReq("GET", "/api/settings"),
				db,
				async () => owner,
				now,
			)
		).json();
		expect(ownerGet.settings.displayName).toBe("Gabriel");
		expect(ownerGet.measurements).toHaveLength(1);
		expect(ownerGet.tokens).toHaveLength(1);
		expect(ownerGet.tokens[0].digest).toBeUndefined();

		const otherGet = await (
			await settingsHandler(
				makeReq("GET", "/api/settings"),
				db,
				async () => other,
				now,
			)
		).json();
		expect(otherGet.settings.revision).toBe(0);
		expect(otherGet.measurements).toEqual([]);
		expect(otherGet.tokens).toEqual([]);

		// Dashboard honors saved maxHr without crashing
		const dashRes = await dashboard(
			makeReq("GET", "/api/dashboard"),
			db,
			async () => owner,
			now,
		);
		expect(dashRes.status).toBe(200);

		// 4. Export JSON & CSV exclude tokens/secrets
		expect(
			(
				await exportHandler(
					makeReq("GET", "/api/export?format=json"),
					db,
					async () => null,
					now,
				)
			).status,
		).toBe(401);

		const jsonExportRes = await exportHandler(
			makeReq("GET", "/api/export?format=json"),
			db,
			async () => owner,
			now,
		);
		expect(jsonExportRes.status).toBe(200);
		const jsonExportText = await jsonExportRes.text();
		const jsonExport = JSON.parse(jsonExportText);
		expect(jsonExport.samples).toHaveLength(6);
		expect(jsonExport.bodyMeasurements).toHaveLength(1);
		expect(jsonExport.settings.displayName).toBe("Gabriel");
		expect(jsonExportText).not.toContain("b".repeat(64));

		const csvExportRes = await exportHandler(
			makeReq("GET", "/api/export?format=csv"),
			db,
			async () => owner,
			now,
		);
		expect(csvExportRes.status).toBe(200);
		const csvText = await csvExportRes.text();
		expect(csvText).toContain("weightKg,78.4,kg");
		expect(csvText).toContain("spo2,97,%");

		// 5. Backup v9 round-trip and v8 -> v9 restore
		const key = randomBytes(32);
		const v9Bytes = await db(owner, (q) => backup(q, owner, key));
		expect(decrypt(v9Bytes, key, owner).version).toBe(9);
		await dest.exec(fullSchema);
		await connect(dest, true)(owner, (q) => restore(q, owner, key, v9Bytes));
		const v9Copy = await connect(dest)(owner, (q) => backup(q, owner, key));
		expect(decrypt(v9Copy, key, owner)).toEqual(decrypt(v9Bytes, key, owner));

		const legacySrc = new PGlite();
		const modernDest = new PGlite();
		try {
			await legacySrc.exec(v8Schema);
			const legacyBytes = await connect(legacySrc)(owner, (q) =>
				backup(q, owner, key),
			);
			expect(decrypt(legacyBytes, key, owner).version).toBe(8);
			await modernDest.exec(fullSchema);
			await connect(modernDest, true)(owner, (q) =>
				restore(q, owner, key, legacyBytes),
			);
		} finally {
			await legacySrc.close();
			await modernDest.close();
		}
	} finally {
		vi.unstubAllEnvs();
		await pg.close();
		await dest.close();
	}
}, 40000);
