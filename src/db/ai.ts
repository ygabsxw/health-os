import { randomUUID } from "node:crypto";
import { HttpError } from "../server/security.ts";
import type {
	AiAuditEvent,
	AiChatMessage,
	AiConsentInput,
	AiConsentState,
	AiProvider,
	AiResponse,
} from "../validation/ai.ts";
import type { Query } from "./connection.ts";
import { canonical } from "./records.ts";

type ConsentBody = {
	enabled: boolean;
	provider: AiConsentState["provider"];
	model: string | null;
	categories: AiConsentState["categories"];
	dailyLimit: number;
	fallbackProviders?: AiProvider[];
};

const defaultConsent: AiConsentState = {
	revision: 0,
	enabled: false,
	provider: null,
	model: null,
	categories: [],
	dailyLimit: 12,
	fallbackProviders: [],
	updatedAt: null,
};

async function isAiSchemaReady(q: Query) {
	const [row] = await q<{ ready: boolean }>(
		`SELECT to_regclass('health.ai_consents') IS NOT NULL
  AND to_regclass('health.ai_events') IS NOT NULL AS ready`,
	);
	return !!row?.ready;
}

export type AiDbState = {
	ready: boolean;
	consent: AiConsentState;
	usedToday: number;
	recentEvents: AiAuditEvent[];
};

export async function loadAiState(
	q: Query,
	today: string,
	timezone: string,
): Promise<AiDbState> {
	if (!(await isAiSchemaReady(q))) {
		return {
			ready: false,
			consent: { ...defaultConsent },
			usedToday: 0,
			recentEvents: [],
		};
	}
	const [consentRow] = await q<{
		revision: number;
		body: ConsentBody;
		created_at: string;
	}>(
		`SELECT revision, body, created_at::text AS created_at
 FROM health.ai_consents
 ORDER BY revision DESC LIMIT 1`,
	);
	const [usageRow] = await q<{ count: number }>(
		`SELECT count(*)::int AS count
 FROM health.ai_events
 WHERE kind IN ('briefing','coach','nutrition_photo')
  AND status='ok'
  AND (created_at AT TIME ZONE $1)::date = $2::date`,
		[timezone, today],
	);
	const eventRows = await q<{
		id: string;
		kind: AiAuditEvent["kind"];
		provider: string;
		model: string;
		categories: string[];
		tools: string[];
		status: AiAuditEvent["status"];
		created_at: string;
	}>(
		`SELECT id, kind, provider, model, categories, tools, status, created_at::text AS created_at
 FROM health.ai_events
 ORDER BY created_at DESC LIMIT 12`,
	);
	const consent: AiConsentState = consentRow
		? {
				revision: consentRow.revision,
				enabled: Boolean(consentRow.body.enabled),
				provider: consentRow.body.provider ?? null,
				model: consentRow.body.model ?? null,
				categories: Array.isArray(consentRow.body.categories)
					? consentRow.body.categories
					: [],
				dailyLimit:
					typeof consentRow.body.dailyLimit === "number"
						? consentRow.body.dailyLimit
						: 12,
				fallbackProviders: Array.isArray(consentRow.body.fallbackProviders)
					? consentRow.body.fallbackProviders
					: [],
				updatedAt: consentRow.created_at,
			}
		: { ...defaultConsent };
	return {
		ready: true,
		consent,
		usedToday: usageRow?.count ?? 0,
		recentEvents: eventRows.map((row) => ({
			id: row.id,
			kind: row.kind,
			provider: row.provider,
			model: row.model,
			categories: row.categories ?? [],
			tools: row.tools ?? [],
			status: row.status,
			createdAt: row.created_at,
		})),
	};
}

export async function saveAiConsent(
	q: Query,
	owner: string,
	input: Omit<AiConsentInput, "fallbackProviders"> & {
		fallbackProviders?: AiProvider[];
	},
): Promise<AiConsentState> {
	if (!(await isAiSchemaReady(q))) throw new HttpError(503);
	await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
		`${owner}:ai:consent`,
	]);
	const [prior] = await q<{
		revision: number;
		body: ConsentBody;
		created_at: string;
	}>(
		`SELECT revision, body, created_at::text AS created_at
 FROM health.ai_consents
 ORDER BY revision DESC LIMIT 1`,
	);
	const categories = [...new Set(input.categories)];
	const body: ConsentBody = {
		enabled: input.enabled,
		provider: input.enabled ? input.provider : null,
		model: input.enabled ? input.model || null : null,
		categories: input.enabled ? categories : [],
		dailyLimit: input.dailyLimit,
		fallbackProviders: input.enabled
			? [...new Set(input.fallbackProviders ?? [])].filter(
					(p) => p !== input.provider,
				)
			: [],
	};
	const encoded = canonical(body);
	if (prior && canonical(prior.body) === encoded) {
		return {
			revision: prior.revision,
			...body,
			updatedAt: prior.created_at,
		};
	}
	if ((prior?.revision ?? 0) !== input.previous) throw new HttpError(409);
	const revision = input.previous + 1;
	const [inserted] = await q<{ created_at: string }>(
		`INSERT INTO health.ai_consents(owner_id, revision, body)
 VALUES($1, $2, $3::jsonb)
 RETURNING created_at::text AS created_at`,
		[owner, revision, encoded],
	);
	await q(
		`INSERT INTO health.ai_events(owner_id, id, kind, provider, model, categories, tools, status)
 VALUES($1, $2, 'consent', $3, $4, $5, $6, $7)`,
		[
			owner,
			randomUUID(),
			body.provider ?? "none",
			body.model ?? "none",
			body.categories,
			[],
			body.enabled ? "ok" : "denied",
		],
	);
	return {
		revision,
		...body,
		updatedAt: inserted?.created_at ?? new Date().toISOString(),
	};
}

export async function recordAiEvent(
	q: Query,
	owner: string,
	event: {
		kind: "briefing" | "coach" | "nutrition_photo";
		provider: string;
		model: string;
		categories: string[];
		tools: string[];
		status: AiAuditEvent["status"];
	},
) {
	if (!(await isAiSchemaReady(q))) return;
	await q(
		`INSERT INTO health.ai_events(owner_id, id, kind, provider, model, categories, tools, status)
 VALUES($1, $2, $3, $4, $5, $6, $7, $8)`,
		[
			owner,
			randomUUID(),
			event.kind,
			event.provider,
			event.model,
			event.categories,
			event.tools,
			event.status,
		],
	);
}

async function isChatSchemaReady(q: Query) {
	const [row] = await q<{ ready: boolean }>(
		"SELECT to_regclass('health.ai_chat_messages') IS NOT NULL AS ready",
	);
	return !!row?.ready;
}

export async function loadChatMessages(
	q: Query,
	threadId?: string,
	limit = 30,
): Promise<{
	ready: boolean;
	threadId: string | null;
	messages: AiChatMessage[];
}> {
	if (!(await isChatSchemaReady(q))) {
		return { ready: false, threadId: null, messages: [] };
	}
	const cleared = await q<{ thread_id: string }>(
		`SELECT thread_id::text AS thread_id
 FROM health.ai_chat_messages
 WHERE deleted=true
 ORDER BY created_at DESC LIMIT 50`,
	);
	const clearedSet = new Set(cleared.map((r) => r.thread_id));
	let activeThread = threadId && !clearedSet.has(threadId) ? threadId : null;
	if (!activeThread) {
		const [latest] = await q<{ thread_id: string }>(
			`SELECT thread_id::text AS thread_id
 FROM health.ai_chat_messages
 WHERE deleted=false
 ORDER BY created_at DESC LIMIT 1`,
		);
		if (latest && !clearedSet.has(latest.thread_id)) {
			activeThread = latest.thread_id;
		}
	}
	if (!activeThread) {
		return { ready: true, threadId: null, messages: [] };
	}
	const rows = await q<{
		id: string;
		thread_id: string;
		role: "user" | "assistant";
		content: string;
		response: AiResponse | null;
		created_at: string;
	}>(
		`SELECT id::text AS id, thread_id::text AS thread_id, role, content, response, created_at::text AS created_at
 FROM health.ai_chat_messages
 WHERE thread_id=$1::uuid AND deleted=false
 ORDER BY created_at DESC LIMIT $2`,
		[activeThread, Math.max(1, Math.min(100, Math.trunc(limit)))],
	);
	return {
		ready: true,
		threadId: activeThread,
		messages: rows.reverse().map((r) => ({
			id: r.id,
			threadId: r.thread_id,
			role: r.role,
			content: r.content,
			response: r.response,
			createdAt: r.created_at,
		})),
	};
}

export async function saveChatMessage(
	q: Query,
	owner: string,
	msg: {
		threadId: string;
		role: "user" | "assistant";
		content: string;
		response?: AiResponse | null;
	},
) {
	if (!(await isChatSchemaReady(q))) return null;
	const id = randomUUID();
	const [row] = await q<{ created_at: string }>(
		`INSERT INTO health.ai_chat_messages(owner_id, id, thread_id, role, content, response, deleted)
 VALUES($1, $2::uuid, $3::uuid, $4, $5, $6::jsonb, false)
 RETURNING created_at::text AS created_at`,
		[
			owner,
			id,
			msg.threadId,
			msg.role,
			msg.content.slice(0, 4000),
			msg.response ? JSON.stringify(msg.response) : null,
		],
	);
	return {
		id,
		threadId: msg.threadId,
		role: msg.role,
		content: msg.content,
		response: msg.response ?? null,
		createdAt: row?.created_at ?? new Date().toISOString(),
	} satisfies AiChatMessage;
}

export async function clearChatHistory(
	q: Query,
	owner: string,
	threadId?: string,
) {
	if (!(await isChatSchemaReady(q))) return;
	const target =
		threadId ??
		(
			await q<{ thread_id: string }>(
				`SELECT thread_id::text AS thread_id
 FROM health.ai_chat_messages
 WHERE deleted=false
 ORDER BY created_at DESC LIMIT 1`,
			)
		)[0]?.thread_id;
	if (!target) return;
	await q(
		`INSERT INTO health.ai_chat_messages(owner_id, id, thread_id, role, content, response, deleted)
 VALUES($1, $2::uuid, $3::uuid, 'assistant', '', NULL, true)`,
		[owner, randomUUID(), target],
	);
}
