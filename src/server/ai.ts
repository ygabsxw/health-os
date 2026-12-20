import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
	BRIEFING_TOOLS,
	type ChatTurn,
	prepareAiExecution,
	runPreparedAi,
} from "../ai/gateway.ts";
import { configuredProviders } from "../ai/providers.ts";
import { selectToolsForQuestion } from "../ai/tools.ts";
import {
	clearChatHistory,
	loadAiState,
	loadChatMessages,
	recordAiEvent,
	saveAiConsent,
	saveChatMessage,
} from "../db/ai.ts";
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
const threadQuery = z.strictObject({
	threadId: z.uuid().optional(),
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
		const plan = await db(owner, (q) =>
			prepareAiExecution({
				q,
				owner,
				kind: "briefing",
				day: today,
				days: 7,
				now,
				timezone,
				requestedTools: BRIEFING_TOOLS,
				forceRefresh: parsed.refresh === "1",
				overrideProvider: parsed.provider,
				overrideModel: parsed.model,
			}),
		);
		if (plan.mode === "done") {
			const doneEvent = plan.event;
			if (doneEvent && maySave()) {
				await db(owner, (q) => recordAiEvent(q, owner, doneEvent));
			}
			return json(plan.response);
		}
		// External HTTP call happens outside any Postgres transaction.
		const outcome = await runPreparedAi(plan, fetchImpl);
		if (maySave()) {
			await db(owner, async (q) => {
				await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
					`${owner}:ai:quota`,
				]);
				await recordAiEvent(q, owner, outcome.event);
			});
		}
		return json(outcome.response);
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
		const url = new URL(request.url);
		if (request.method === "GET") {
			reads();
			const query = threadQuery.parse(Object.fromEntries(url.searchParams));
			const history = await db(owner, (q) =>
				loadChatMessages(q, query.threadId, 30),
			);
			return json(history);
		}
		if (request.method === "DELETE") {
			writes();
			if (!trustedRequest(request) || !maySave()) throw new HttpError(403);
			const query = threadQuery.parse(Object.fromEntries(url.searchParams));
			await db(owner, (q) => clearChatHistory(q, owner, query.threadId));
			return json({ cleared: true });
		}
		if (request.method !== "POST") throw new HttpError(405);
		writes();
		if (!trustedRequest(request) || url.search) throw new HttpError(403);
		const input = aiCoachRequest.parse(await readBody(request, 4096));
		const timezone = zone();
		const today = localDay(now, timezone);
		const wantStream =
			input.stream === true ||
			request.headers.get("accept")?.includes("text/event-stream");
		const threadId = input.threadId ?? randomUUID();

		const executeCoach = async (
			emit?: (event: string, data: unknown) => void,
		) => {
			emit?.("status", { stage: "coletando_dados" });
			const { plan, priorTurns } = await db(owner, async (q) => {
				const loaded = await loadChatMessages(q, input.threadId, 12);
				const turns: ChatTurn[] = loaded.messages.map((m) => ({
					role: m.role,
					content:
						m.role === "assistant" && m.response
							? m.response.summary
							: m.content,
				}));
				const prepared = await prepareAiExecution({
					q,
					owner,
					kind: "coach",
					day: today,
					days: input.days,
					now,
					timezone,
					requestedTools: selectToolsForQuestion(input.question),
					question: input.question,
					history: turns,
					overrideProvider: input.provider,
					overrideModel: input.model,
				});
				return { plan: prepared, priorTurns: turns };
			});
			void priorTurns;

			let response: Awaited<ReturnType<typeof runPreparedAi>>["response"];
			let event: Awaited<ReturnType<typeof runPreparedAi>>["event"] | null;
			if (plan.mode === "done") {
				response = plan.response;
				event = plan.event;
			} else {
				emit?.("status", {
					stage: "consultando_modelo",
					provider: plan.primaryProvider,
				});
				const outcome = await runPreparedAi(plan, fetchImpl);
				response = outcome.response;
				event = outcome.event;
			}
			if (maySave()) {
				await db(owner, async (q) => {
					await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
						`${owner}:ai:quota`,
					]);
					if (event) await recordAiEvent(q, owner, event);
					await saveChatMessage(q, owner, {
						threadId,
						role: "user",
						content: input.question,
					});
					await saveChatMessage(q, owner, {
						threadId,
						role: "assistant",
						content: response.summary,
						response,
					});
				});
			}
			return { ...response, threadId };
		};

		if (wantStream) {
			const encoder = new TextEncoder();
			const stream = new ReadableStream({
				async start(controller) {
					const send = (event: string, data: unknown) => {
						controller.enqueue(
							encoder.encode(
								`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
							),
						);
					};
					try {
						const result = await executeCoach(send);
						send("result", result);
					} catch {
						send("error", { error: "unavailable" });
					} finally {
						controller.close();
					}
				},
			});
			return new Response(stream, {
				status: 200,
				headers: {
					"Content-Type": "text/event-stream; charset=utf-8",
					"Cache-Control": "private, no-store, no-transform",
					Connection: "keep-alive",
				},
			});
		}

		const result = await executeCoach();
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
