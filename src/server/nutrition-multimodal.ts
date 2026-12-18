import { z } from "zod";
import { isProviderConfigured } from "../ai/providers.ts";
import { publicFoods } from "../data/foods.ts";
import { loadAiState, recordAiEvent } from "../db/ai.ts";
import type { Database } from "../db/connection.ts";
import { localDay } from "../engines/contracts.ts";
import { matchFoodInCatalog } from "../engines/nutrition-parser.ts";
import { readBody } from "../validation/batches.ts";
import {
	barcodeRequest,
	photoModelOutput,
	photoRequest,
} from "../validation/multimodal.ts";
import type { Food, FoodRecord } from "../validation/nutrition.ts";
import { zone } from "./lab.ts";
import { HttpError, limiter, trustedRequest } from "./security.ts";

const barcodeLimit = limiter(20);
const photoLimit = limiter(10);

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
		const per100 = {
			kcal: boundedNutrient(nutr["energy-kcal_100g"], 1000),
			protein: boundedNutrient(nutr.proteins_100g, 100),
			fat: boundedNutrient(nutr.fat_100g, 100),
			carbs: boundedNutrient(nutr.carbohydrates_100g, 100),
			fiber: boundedNutrient(nutr.fiber_100g, 100),
			sodium: boundedNutrient(nutr.sodium_100g, 100),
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

function stripJsonFence(text: string): string {
	const trimmed = text.trim();
	const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
	return fenced?.[1]?.trim() ?? trimmed;
}

const PHOTO_PROMPT = [
	"Identifique os alimentos visíveis nesta foto de refeição para o Health OS (pt-BR).",
	'Responda EXCLUSIVAMENTE em JSON válido: {"items":[{"name":"string","grams":100,"note":"opcional"}]}.',
	"Não dê recomendações médicas nem presuma nutrientes exatos; apenas estime os alimentos visíveis e porções em gramas.",
].join("\n");

async function callVisionProvider(
	provider: "gemini" | "ollama",
	requestedModel: string | null,
	mimeType: string,
	imageBase64: string,
	fetchImpl: typeof fetch,
) {
	if (provider === "gemini") {
		const key = process.env.AI_GEMINI_API_KEY?.trim();
		if (!key) throw Error("provider_unconfigured");
		const model =
			requestedModel?.trim() ||
			process.env.AI_GEMINI_MODEL?.trim() ||
			"gemini-2.5-flash";
		if (!/^[a-zA-Z0-9._:/-]{1,80}$/.test(model)) throw Error("invalid_model");
		const res = await fetchImpl(
			`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
			{
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"x-goog-api-key": key,
				},
				body: JSON.stringify({
					contents: [
						{
							role: "user",
							parts: [
								{ text: PHOTO_PROMPT },
								{ inlineData: { mimeType, data: imageBase64 } },
							],
						},
					],
					generationConfig: {
						temperature: 0.2,
						maxOutputTokens: 700,
						responseMimeType: "application/json",
					},
				}),
				redirect: "manual",
				signal: AbortSignal.timeout(15000),
			},
		);
		if (res.status >= 300 && res.status < 400)
			throw Error("unexpected_redirect");
		if (!res.ok) throw Error(`provider_http_${res.status}`);
		const data = (await res.json()) as {
			candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
		};
		const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
		if (!text) throw Error("empty_model_output");
		return { model, parsed: JSON.parse(stripJsonFence(text)) };
	}

	const rawBase = process.env.AI_OLLAMA_BASE_URL?.trim();
	if (!rawBase) throw Error("provider_unconfigured");
	const url = new URL(rawBase);
	if (
		url.protocol !== "http:" ||
		(url.hostname !== "127.0.0.1" && url.hostname !== "localhost")
	) {
		throw Error("invalid_ollama_url");
	}
	const model =
		requestedModel?.trim() || process.env.AI_OLLAMA_MODEL?.trim() || "llava";
	const res = await fetchImpl(`${url.origin}/api/chat`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			model,
			stream: false,
			format: "json",
			messages: [
				{ role: "user", content: PHOTO_PROMPT, images: [imageBase64] },
			],
		}),
		redirect: "manual",
		signal: AbortSignal.timeout(15000),
	});
	if (res.status >= 300 && res.status < 400) throw Error("unexpected_redirect");
	if (!res.ok) throw Error(`provider_http_${res.status}`);
	const data = (await res.json()) as { message?: { content?: string } };
	const text = data.message?.content;
	if (!text) throw Error("empty_model_output");
	return { model, parsed: JSON.parse(stripJsonFence(text)) };
}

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

		const result = await db(owner, async (q) => {
			const state = await loadAiState(q, today, timezone);
			const provider = state.consent.provider;
			if (!state.consent.enabled || !provider) {
				return {
					mode: "unavailable" as const,
					reason: "consent_disabled",
					candidates: [],
				};
			}
			if (!state.consent.categories.includes("nutrition")) {
				return {
					mode: "unavailable" as const,
					reason: "nutrition_category_not_consented",
					candidates: [],
				};
			}
			if (provider !== "gemini" && provider !== "ollama") {
				return {
					mode: "unavailable" as const,
					reason: "provider_not_multimodal",
					candidates: [],
				};
			}
			if (provider !== "ollama" && process.env.ALLOW_REMOTE_HEALTH !== "true") {
				return {
					mode: "unavailable" as const,
					reason: "remote_egress_disabled",
					candidates: [],
				};
			}
			if (!isProviderConfigured(provider)) {
				return {
					mode: "unavailable" as const,
					reason: "provider_unconfigured",
					candidates: [],
				};
			}
			if (state.usedToday >= state.consent.dailyLimit) {
				await recordAiEvent(q, owner, {
					kind: "nutrition_photo",
					provider,
					model: state.consent.model ?? "default",
					categories: ["nutrition"],
					tools: [],
					status: "rate_limited",
				});
				return {
					mode: "unavailable" as const,
					reason: "daily_quota_exceeded",
					candidates: [],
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

			try {
				const vision = await callVisionProvider(
					provider,
					state.consent.model,
					body.mimeType,
					body.imageBase64,
					fetchImpl,
				);
				const output = photoModelOutput.parse(vision.parsed);
				const candidates = output.items.map((item) => {
					const match = matchFoodInCatalog(item.name, catalog);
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
				await recordAiEvent(q, owner, {
					kind: "nutrition_photo",
					provider,
					model: vision.model,
					categories: ["nutrition"],
					tools: [],
					status: "ok",
				});
				return {
					mode: "ai" as const,
					reason: "ok",
					candidates,
				};
			} catch (error) {
				console.error("nutrition_photo_fallback", {
					provider,
					reason:
						error instanceof Error ? error.message.slice(0, 60) : "unknown",
				});
				await recordAiEvent(q, owner, {
					kind: "nutrition_photo",
					provider,
					model: state.consent.model ?? "default",
					categories: ["nutrition"],
					tools: [],
					status: "error",
				});
				return {
					mode: "unavailable" as const,
					reason: "provider_error",
					candidates: [],
				};
			}
		});
		return json(result);
	} catch (error) {
		return handleError(error);
	}
}
