import { z } from "zod";

export const aiProvider = z.enum([
	"gemini",
	"groq",
	"openrouter",
	"qwen",
	"ollama",
]);
export type AiProvider = z.infer<typeof aiProvider>;

export const aiCategory = z.enum([
	"recovery",
	"sleep",
	"training",
	"nutrition",
	"habits",
]);
export type AiCategory = z.infer<typeof aiCategory>;

export const aiToolName = z.enum([
	"getRecoveryTrend",
	"getMuscleLoad",
	"getHabitImpact",
	"getSleepStatistics",
	"getWorkoutProgress",
	"getEnergyHistory",
	"getTrainingCalendar",
	"getMuscleReadiness",
	"getNutritionSummary",
]);
export type AiToolName = z.infer<typeof aiToolName>;

export const aiConsentInput = z
	.strictObject({
		previous: z.number().int().min(0),
		enabled: z.boolean(),
		provider: aiProvider.nullable(),
		model: z.string().trim().max(80).nullable(),
		categories: z.array(aiCategory).max(5),
		dailyLimit: z.number().int().min(1).max(30).default(12),
		fallbackProviders: z.array(aiProvider).max(4).optional().default([]),
	})
	.refine((v) => !v.enabled || v.provider !== null, {
		message: "provider_required",
	});
export type AiConsentInput = z.infer<typeof aiConsentInput>;

export type AiConsentState = {
	revision: number;
	enabled: boolean;
	provider: AiProvider | null;
	model: string | null;
	categories: AiCategory[];
	dailyLimit: number;
	fallbackProviders?: AiProvider[];
	updatedAt: string | null;
};

export type AiAuditEvent = {
	id: string;
	kind: "consent" | "briefing" | "coach" | "nutrition_photo";
	provider: string;
	model: string;
	categories: string[];
	tools: string[];
	status: "ok" | "fallback" | "denied" | "error" | "rate_limited";
	createdAt: string;
};

export const aiCoachRequest = z.strictObject({
	question: z.string().trim().min(3).max(600),
	days: z.union([z.literal(7), z.literal(14), z.literal(30)]).default(14),
	provider: aiProvider.optional(),
	model: z.string().trim().min(1).max(80).optional(),
	threadId: z.uuid().optional(),
	stream: z.boolean().optional(),
});
export type AiCoachRequest = z.infer<typeof aiCoachRequest>;

export type AiChatMessage = {
	id: string;
	threadId: string;
	role: "user" | "assistant";
	content: string;
	response: AiResponse | null;
	createdAt: string;
};

export const aiFact = z.strictObject({
	statement: z.string().trim().min(1).max(280),
	source: z.string().trim().min(1).max(80),
	date: z.string().trim().min(1).max(40),
});
export type AiFact = z.infer<typeof aiFact>;

export const aiHypothesis = z.strictObject({
	statement: z.string().trim().min(1).max(280),
	basis: z.string().trim().min(1).max(160),
});
export type AiHypothesis = z.infer<typeof aiHypothesis>;

export const aiModelJsonOutput = z
	.object({
		summary: z.string().trim().min(1),
		facts: z
			.array(
				z.object({
					statement: z.string().trim().min(1),
					source: z.string().trim().min(1).default("Health OS"),
					date: z.string().trim().min(1).default("recente"),
				}),
			)
			.default([]),
		hypotheses: z
			.array(
				z.object({
					statement: z.string().trim().min(1),
					basis: z.string().trim().min(1).default("Registros sincronizados"),
				}),
			)
			.default([]),
		actions: z
			.array(
				z.union([
					z.string().trim().min(1),
					z
						.object({
							action: z.string().trim().min(1).optional(),
							text: z.string().trim().min(1).optional(),
							title: z.string().trim().min(1).optional(),
						})
						.transform((o) => o.action ?? o.text ?? o.title ?? ""),
				]),
			)
			.default([]),
	})
	.transform((raw) => ({
		summary: raw.summary.slice(0, 1200),
		facts: raw.facts.slice(0, 12).map((f) => ({
			statement: f.statement.slice(0, 280),
			source: f.source.slice(0, 80),
			date: f.date.slice(0, 40),
		})),
		hypotheses: raw.hypotheses.slice(0, 6).map((h) => ({
			statement: h.statement.slice(0, 280),
			basis: h.basis.slice(0, 160),
		})),
		actions: raw.actions
			.map((a) => a.trim())
			.filter(Boolean)
			.slice(0, 6)
			.map((a) => a.slice(0, 240)),
	}));
export type AiModelJsonOutput = z.infer<typeof aiModelJsonOutput>;

export const aiResponseSchema = z.strictObject({
	mode: z.enum(["ai", "deterministic"]),
	provider: z.string().min(1).max(40),
	model: z.string().min(1).max(80),
	day: z.iso.date(),
	summary: z.string().min(1).max(1200),
	facts: z.array(aiFact).max(12),
	hypotheses: z.array(aiHypothesis).max(6),
	actions: z.array(z.string().min(1).max(240)).max(6),
	toolsUsed: z.array(aiToolName).max(aiToolName.options.length),
	disclaimer: z.string().min(1).max(200),
	quota: z
		.strictObject({
			usedToday: z.number().int().min(0),
			limit: z.number().int().min(1),
		})
		.optional(),
	fallbackReason: z.string().max(120).optional(),
	threadId: z.uuid().optional(),
});
export type AiResponse = z.infer<typeof aiResponseSchema>;
