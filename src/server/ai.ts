import { z } from "zod";
import { answerCoachQuestion, generateBriefing } from "../ai/gateway.ts";
import { configuredProviders } from "../ai/providers.ts";
import { loadAiState, saveAiConsent } from "../db/ai.ts";
import type { Database } from "../db/connection.ts";
import { localDay } from "../engines/contracts.ts";
import {
	aiCoachRequest,
	aiConsentInput,
	aiProvider,
} from "../validation/ai.ts";
import { readBody } from "../validation/batches.ts";
import { maySave, zone } from "./lab.ts";
import { HttpError, limiter, trustedRequest } from "./security.ts";

const reads = limiter(30);
const writes = limiter(12);
const briefingQuery = z.strictObject({
	refresh: z.enum(["1"]).optional(),
	provider: aiProvider.optional(),
	model: z.string().trim().min(1).max(80).optional(),
});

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

export async function aiBriefing(
	request: Request,
	db: Database,
	session: () => Promise<string | null>,
	now = new Date(),
	fetchImpl: typeof fetch = fetch,
) {
	try {
		const owner = await session();
		if (!owner) throw new HttpError(401);
		if (request.method !== "GET") throw new HttpError(405);
		reads();
		const url = new URL(request.url);
		const parsed = briefingQuery.parse(Object.fromEntries(url.searchParams));
		const timezone = zone();
		const today = localDay(now, timezone);
		const result = await db(owner, (q) =>
			generateBriefing({
				q,
				owner,
				day: today,
				now,
				timezone,
				forceRefresh: parsed.refresh === "1",
				overrideProvider: parsed.provider,
				overrideModel: parsed.model,
				fetchImpl,
			}),
		);
		return json(result);
	} catch (error) {
		return handleError(error);
	}
}

export async function aiCoach(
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
		writes();
		const url = new URL(request.url);
		if (!trustedRequest(request) || url.search) throw new HttpError(403);
		const input = aiCoachRequest.parse(await readBody(request, 4096));
		const timezone = zone();
		const today = localDay(now, timezone);
		const result = await db(owner, (q) =>
			answerCoachQuestion({
				q,
				owner,
				day: today,
				question: input.question,
				days: input.days,
				now,
				timezone,
				overrideProvider: input.provider,
				overrideModel: input.model,
				fetchImpl,
			}),
		);
		return json(result);
	} catch (error) {
		return handleError(error);
	}
}

export async function aiConsent(
	request: Request,
	db: Database,
	session: () => Promise<string | null>,
	now = new Date(),
) {
	try {
		const owner = await session();
		if (!owner) throw new HttpError(401);
		const timezone = zone();
		const today = localDay(now, timezone);
		const url = new URL(request.url);
		if (request.method === "GET") {
			reads();
			if (url.search) throw new HttpError(400);
			const state = await db(owner, (q) => loadAiState(q, today, timezone));
			return json({
				...state,
				providers: configuredProviders(),
				canSave: state.ready && maySave(),
			});
		}
		if (request.method === "POST") {
			writes();
			if (!trustedRequest(request) || !maySave() || url.search) {
				throw new HttpError(403);
			}
			const input = aiConsentInput.parse(await readBody(request, 4096));
			const consent = await db(owner, (q) => saveAiConsent(q, owner, input));
			return json({
				consent,
				providers: configuredProviders(),
				canSave: true,
			});
		}
		throw new HttpError(405);
	} catch (error) {
		return handleError(error);
	}
}
