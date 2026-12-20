import { z } from "zod";
import { envDailyLimit } from "../ai/gateway.ts";
import { callVisionProvider, isProviderConfigured } from "../ai/providers.ts";
import { publicFoods } from "../data/foods.ts";
import { loadAiState, recordAiEvent } from "../db/ai.ts";
import type { Database } from "../db/connection.ts";
import { localDay } from "../engines/contracts.ts";
import { matchFoodInCatalog } from "../engines/nutrition-parser.ts";
import type { AiProvider } from "../validation/ai.ts";
import { readBody } from "../validation/batches.ts";
import {
	barcodeRequest,
	photoModelOutput,
	photoRequest,
} from "../validation/multimodal.ts";
import type { Food, FoodRecord } from "../validation/nutrition.ts";
import { maySave, zone } from "./lab.ts";
import { HttpError, limiter, trustedRequest } from "./security.ts";

const barcodeLimit = limiter(20);
const photoLimit = limiter(10);
const VISION_PROVIDERS = new Set<AiProvider>([
	"ollama",
	"gemini",
	"openrouter",
	"qwen",
]);

function json(body: object, status = 200) {
	return Response.json(body, {
		status,
		headers: { "Cache-Control": "private, no-store" },
	});
}

function handleError(error: unknown) {
	return json(
		{ error: "unavailable" },
		error instanceof HttpError
			? error.status
			: error instanceof z.ZodError
				? 400
				: 503,
	);
}

function boundedNutrient(value: unknown, max: number): number | null {
	return typeof value === "number" &&
		Number.isFinite(value) &&
		value >= 0 &&
		value <= max
		? Math.round(value * 100) / 100
		: null;
}

export async function nutritionBarcode(
	request: Request,
	session: () => Promise<string | null>,
	fetchImpl: typeof fetch = fetch,
) {
	try {
		const owner = await session();
		if (!owner) throw new HttpError(401);
		if (request.method !== "POST") throw new HttpError(405);
		barcodeLimit();
		if (!trustedRequest(request) || new URL(request.url).search) {
			throw new HttpError(403);
		}
		const { code } = barcodeRequest.parse(await readBody(request, 1024));
		const res = await fetchImpl(
			`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,brands,nutriments,serving_quantity,code`,
			{
				method: "GET",
				headers: { "User-Agent": "HealthOS/1.0 (personal-use)" },
				redirect: "manual",
				signal: AbortSignal.timeout(10000),
			},
		);
		if (res.status >= 300 && res.status < 400) {
			throw Error("unexpected_redirect");
		}
		if (res.status === 404) {
			return json({ found: false, code, food: null, suggestedGrams: null });
		}
		if (!res.ok) throw Error(`off_http_${res.status}`);
		const payload = (await res.json()) as {
			status?: number;
			product?: {
				product_name?: string;
				brands?: string;
				serving_quantity?: number | string;
				nutriments?: Record<string, unknown>;
			};
		};
		if (!payload.product || payload.status === 0) {
			return json({ found: false, code, food: null, suggestedGrams: null });
		}
		const product = payload.product;
		const nutr = product.nutriments ?? {};
		// Open Food Facts reports sodium_100g in grams/100g; Health OS stores mg/100g.
		const sodiumMg =
			typeof nutr.sodium_100g === "number" && Number.isFinite(nutr.sodium_100g)
				? boundedNutrient(nutr.sodium_100g * 1000, 100_000)
				: null;
		const per100 = {
			kcal: boundedNutrient(nutr["energy-kcal_100g"], 1000),
			protein: boundedNutrient(nutr.proteins_100g, 100),
			fat: boundedNutrient(nutr.fat_100g, 100),
			carbs: boundedNutrient(nutr.carbohydrates_100g, 100),
			fiber: boundedNutrient(nutr.fiber_100g, 100),
			sodium: sodiumMg,
		};
		const rawName = product.product_name?.trim() || `Produto ${code}`;
		const brand = product.brands?.split(",")[0]?.trim();
		const name = (
			brand && !rawName.includes(brand) ? `${rawName} (${brand})` : rawName
		).slice(0, 100);
		const rawServing = Number(product.serving_quantity);
		const suggestedGrams =
			Number.isFinite(rawServing) && rawServing > 0 && rawServing <= 2000
				? Math.round(rawServing)
				: 100;
		return json({
			found: true,
			code,
			food: {
				name,
				source: `Open Food Facts · código ${code} · ODbL`,
				per100,
			},
			suggestedGrams,
		});
	} catch (error) {
		return handleError(error);
	}
}

const PHOTO_PROMPT = [
	"Identifique os alimentos visíveis nesta foto de refeição para o Health OS (pt-BR).",
	'Responda EXCLUSIVAMENTE em JSON válido: {"items":[{"name":"string","grams":100,"note":"opcional"}]}.',
	"Não dê recomendações médicas nem presuma nutrientes exatos; apenas estime os alimentos visíveis e porções em gramas.",
].join("\n");

export async function nutritionPhoto(
	request: Request,
	db: Database,
	session: () => Promise<string | null>,
	now = new Date(),
	fetchImpl: typeof fetch = fetch,
) {
	try {
		const owner = await session();
		if (!owner) throw new HttpError(401);
		if (request.method !== "POST") throw new HttpError(405);
		photoLimit();
		if (!trustedRequest(request) || new URL(request.url).search) {
			throw new HttpError(403);
		}
		const body = photoRequest.parse(await readBody(request, 6_000_000));
		const timezone = zone();
		const today = localDay(now, timezone);

		const prep = await db(owner, async (q) => {
			const state = await loadAiState(q, today, timezone);
			const provider = state.consent.provider;
			if (
				!state.consent.enabled ||
				!state.consent.categories.includes("nutrition") ||
				!provider ||
				!VISION_PROVIDERS.has(provider)
			) {
				return {
					ready: false as const,
					reason: "consent_required",
				};
			}
			if (provider !== "ollama" && process.env.ALLOW_REMOTE_HEALTH !== "true") {
				return {
					ready: false as const,
					reason: "remote_egress_disabled",
				};
			}
			if (!isProviderConfigured(provider)) {
				return {
					ready: false as const,
					reason: "provider_unconfigured",
				};
			}
			const limit = Math.min(state.consent.dailyLimit, envDailyLimit());
			if (state.usedToday >= limit) {
				if (maySave()) {
					await recordAiEvent(q, owner, {
						kind: "nutrition_photo",
						provider,
						model: state.consent.model ?? "default",
						categories: ["nutrition"],
						tools: [],
						status: "rate_limited",
					});
				}
				return {
					ready: false as const,
					reason: "daily_quota_exceeded",
				};
			}

			const [schema] = await q<{ ready: boolean }>(
				"SELECT to_regclass('health.nutrition_history') IS NOT NULL AS ready",
			);
			const customFoods = schema?.ready
				? await q<{ id: string; revision: number; body: Food }>(
						`SELECT DISTINCT ON (id) id, revision, body
 FROM health.nutrition_history
 WHERE kind='food'
 ORDER BY id, revision DESC`,
					)
				: [];
			const catalog: FoodRecord[] = [
				...publicFoods,
				...customFoods.map((row) => ({
					id: row.id,
					revision: row.revision,
					...row.body,
				})),
			];
			return {
				ready: true as const,
				provider,
				model: state.consent.model,
				catalog,
			};
		});

		if (!prep.ready) {
			return json({
				mode: "unavailable" as const,
				reason: prep.reason,
				candidates: [],
			});
		}

		// External vision call runs outside any Postgres transaction.
		try {
			const vision = await callVisionProvider(
				prep.provider,
				prep.model,
				PHOTO_PROMPT,
				body.mimeType,
				body.imageBase64,
				fetchImpl,
			);
			const output = photoModelOutput.parse(vision.parsed);
			const candidates = output.items.map((item) => {
				const match = matchFoodInCatalog(item.name, prep.catalog);
				return {
					rawText: item.note ? `${item.name} (${item.note})` : item.name,
					matchedFood: match
						? {
								id: match.food.id,
								revision: match.food.revision,
								name: match.food.name,
							}
						: null,
					grams: Math.round(item.grams),
					estimated: true,
					confidence: match?.confidence ?? 0,
				};
			});
			if (maySave()) {
				await db(owner, async (q) => {
					await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
						`${owner}:ai:quota`,
					]);
					await recordAiEvent(q, owner, {
						kind: "nutrition_photo",
						provider: prep.provider,
						model: vision.model,
						categories: ["nutrition"],
						tools: [],
						status: "ok",
					});
				});
			}
			return json({
				mode: "ai" as const,
				reason: "ok",
				candidates,
			});
		} catch (error) {
			console.error("nutrition_photo_fallback", {
				provider: prep.provider,
				reason: error instanceof Error ? error.message.slice(0, 60) : "unknown",
			});
			if (maySave()) {
				await db(owner, (q) =>
					recordAiEvent(q, owner, {
						kind: "nutrition_photo",
						provider: prep.provider,
						model: prep.model ?? "default",
						categories: ["nutrition"],
						tools: [],
						status: "error",
					}),
				);
			}
			return json({
				mode: "unavailable" as const,
				reason: "provider_error",
				candidates: [],
			});
		}
	} catch (error) {
		return handleError(error);
	}
}
