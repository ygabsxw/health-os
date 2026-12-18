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
	updatedAt: string | null;
};

export type AiAuditEvent = {
	id: string;
	kind: "consent" | "briefing" | "coach";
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
});
export type AiCoachRequest = z.infer<typeof aiCoachRequest>;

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

export const aiModelJsonOutput = z.strictObject({
	summary: z.string().trim().min(1).max(1200),
	facts: z.array(aiFact).max(12),
	hypotheses: z.array(aiHypothesis).max(6),
	actions: z.array(z.string().trim().min(1).max(240)).max(6),
});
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
	toolsUsed: z.array(aiToolName).max(5),
	disclaimer: z.string().min(1).max(200),
	quota: z
		.strictObject({
			usedToday: z.number().int().min(0),
			limit: z.number().int().min(1),
		})
		.optional(),
	fallbackReason: z.string().max(120).optional(),
});
export type AiResponse = z.infer<typeof aiResponseSchema>;
