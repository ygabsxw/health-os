import type { AiProvider } from "../validation/ai.ts";

export type ProviderDescriptor = {
	id: AiProvider;
	label: string;
	configured: boolean;
	defaultModel: string;
	local: boolean;
};

const SAFE_MODEL_RE = /^[a-zA-Z0-9._:/-]{1,80}$/;

function ollamaBaseUrl(): string | null {
	const raw = process.env.AI_OLLAMA_BASE_URL?.trim();
	if (!raw) return null;
	try {
		const url = new URL(raw);
		if (
			url.protocol !== "http:" ||
			(url.hostname !== "127.0.0.1" && url.hostname !== "localhost") ||
			url.username ||
			url.password ||
			url.search ||
			url.hash
		) {
			return null;
		}
		return `${url.origin}${url.pathname === "/" ? "" : url.pathname.replace(/\/+$/, "")}`;
	} catch {
		return null;
	}
}

export function defaultModelFor(provider: AiProvider): string {
	switch (provider) {
		case "gemini":
			return process.env.AI_GEMINI_MODEL?.trim() || "gemini-2.5-flash";
		case "groq":
			return process.env.AI_GROQ_MODEL?.trim() || "llama-3.3-70b-versatile";
		case "openrouter":
			return (
				process.env.AI_OPENROUTER_MODEL?.trim() ||
				"meta-llama/llama-3.3-70b-instruct:free"
			);
		case "qwen":
			return process.env.AI_QWEN_MODEL?.trim() || "qwen-turbo";
		case "ollama":
			return process.env.AI_OLLAMA_MODEL?.trim() || "llama3.2";
	}
}

export function isProviderConfigured(provider: AiProvider): boolean {
	switch (provider) {
		case "gemini":
			// An API key alone cannot identify a data-processing agreement. Free Gemini is never eligible.
			return (
				process.env.AI_GEMINI_PRIVATE_CONTRACT === "true" &&
				Boolean(process.env.AI_GEMINI_API_KEY?.trim())
			);
		case "groq":
			return Boolean(process.env.AI_GROQ_API_KEY?.trim());
		case "openrouter":
			return Boolean(process.env.AI_OPENROUTER_API_KEY?.trim());
		case "qwen":
			return Boolean(process.env.AI_QWEN_API_KEY?.trim());
		case "ollama":
			return ollamaBaseUrl() !== null;
	}
}

export function configuredProviders(): ProviderDescriptor[] {
	const list: Array<{ id: AiProvider; label: string; local: boolean }> = [
		{ id: "gemini", label: "Google Gemini", local: false },
		{ id: "groq", label: "Groq", local: false },
		{ id: "openrouter", label: "OpenRouter", local: false },
		{ id: "qwen", label: "Qwen / Alibaba", local: false },
		{ id: "ollama", label: "Ollama (local)", local: true },
	];
	return list.map((item) => ({
		...item,
		configured: isProviderConfigured(item.id),
		defaultModel: defaultModelFor(item.id),
	}));
}

export function stripJsonFence(text: string): string {
	const trimmed = text.trim();
	const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
	const body = fenced?.[1]?.trim() ?? trimmed;
	const start = body.indexOf("{");
	const end = body.lastIndexOf("}");
	if (start >= 0 && end > start) return body.slice(start, end + 1);
	return body;
}

async function postJson(
	url: string,
	headers: Record<string, string>,
	body: unknown,
	fetchImpl: typeof fetch,
	timeoutMs = 20000,
) {
	const res = await fetchImpl(url, {
		method: "POST",
		headers: { "Content-Type": "application/json", ...headers },
		body: JSON.stringify(body),
		redirect: "manual",
		signal: AbortSignal.timeout(timeoutMs),
	});
	if (res.status >= 300 && res.status < 400) {
		throw Error("unexpected_redirect");
	}
	if (!res.ok) {
		throw Error(`provider_http_${res.status}`);
	}
	return res.json();
}

export async function callProvider(
	provider: AiProvider,
	requestedModel: string | null,
	systemPrompt: string,
	userPrompt: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ model: string; parsed: unknown }> {
	const model = requestedModel?.trim() || defaultModelFor(provider);
	if (!SAFE_MODEL_RE.test(model)) throw Error("invalid_model");

	let rawText: string | undefined;

	if (provider === "gemini") {
		const key = process.env.AI_GEMINI_API_KEY?.trim();
		if (!key) throw Error("provider_unconfigured");
		const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
		const data = (await postJson(
			url,
			{ "x-goog-api-key": key },
			{
				systemInstruction: { parts: [{ text: systemPrompt }] },
				contents: [{ role: "user", parts: [{ text: userPrompt }] }],
				generationConfig: {
					temperature: 0.2,
					maxOutputTokens: 2048,
					responseMimeType: "application/json",
					...(model.startsWith("gemini-2.5")
						? { thinkingConfig: { thinkingBudget: 0 } }
						: {}),
				},
			},
			fetchImpl,
		)) as {
			candidates?: Array<{
				content?: { parts?: Array<{ text?: string }> };
			}>;
		};
		rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
	} else if (provider === "ollama") {
		const base = ollamaBaseUrl();
		if (!base) throw Error("provider_unconfigured");
		const data = (await postJson(
			`${base}/api/chat`,
			{},
			{
				model,
				stream: false,
				format: "json",
				options: { temperature: 0.2, num_predict: 1800 },
				messages: [
					{ role: "system", content: systemPrompt },
					{ role: "user", content: userPrompt },
				],
			},
			fetchImpl,
			45000,
		)) as { message?: { content?: string } };
		rawText = data.message?.content;
	} else {
		const config =
			provider === "groq"
				? {
						key: process.env.AI_GROQ_API_KEY?.trim(),
						url: "https://api.groq.com/openai/v1/chat/completions",
					}
				: provider === "openrouter"
					? {
							key: process.env.AI_OPENROUTER_API_KEY?.trim(),
							url: "https://openrouter.ai/api/v1/chat/completions",
						}
					: {
							key: process.env.AI_QWEN_API_KEY?.trim(),
							url: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions",
						};
		if (!config.key) throw Error("provider_unconfigured");
		const data = (await postJson(
			config.url,
			{ Authorization: `Bearer ${config.key}` },
			{
				model,
				temperature: 0.2,
				max_tokens: 1800,
				response_format: { type: "json_object" },
				messages: [
					{ role: "system", content: systemPrompt },
					{ role: "user", content: userPrompt },
				],
			},
			fetchImpl,
		)) as {
			choices?: Array<{ message?: { content?: string } }>;
		};
		rawText = data.choices?.[0]?.message?.content;
	}

	if (!rawText) throw Error("empty_model_output");
	return { model, parsed: JSON.parse(stripJsonFence(rawText)) };
}

export async function callVisionProvider(
	provider: AiProvider,
	requestedModel: string | null,
	prompt: string,
	mimeType: string,
	imageBase64: string,
	fetchImpl: typeof fetch = fetch,
): Promise<{ model: string; parsed: unknown }> {
	const model =
		requestedModel?.trim() ||
		(provider === "ollama"
			? process.env.AI_OLLAMA_MODEL?.trim() || "llava"
			: defaultModelFor(provider));
	if (!SAFE_MODEL_RE.test(model)) throw Error("invalid_model");

	let rawText: string | undefined;
	if (provider === "gemini") {
		const key = process.env.AI_GEMINI_API_KEY?.trim();
		if (!key) throw Error("provider_unconfigured");
		const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
		const data = (await postJson(
			url,
			{ "x-goog-api-key": key },
			{
				contents: [
					{
						role: "user",
						parts: [
							{ text: prompt },
							{ inlineData: { mimeType, data: imageBase64 } },
						],
					},
				],
				generationConfig: {
					temperature: 0.2,
					maxOutputTokens: 1200,
					responseMimeType: "application/json",
					...(model.startsWith("gemini-2.5")
						? { thinkingConfig: { thinkingBudget: 0 } }
						: {}),
				},
			},
			fetchImpl,
		)) as {
			candidates?: Array<{
				content?: { parts?: Array<{ text?: string }> };
			}>;
		};
		rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
	} else if (provider === "ollama") {
		const base = ollamaBaseUrl();
		if (!base) throw Error("provider_unconfigured");
		const data = (await postJson(
			`${base}/api/chat`,
			{},
			{
				model,
				stream: false,
				format: "json",
				options: { temperature: 0.2, num_predict: 1200 },
				messages: [{ role: "user", content: prompt, images: [imageBase64] }],
			},
			fetchImpl,
			45000,
		)) as { message?: { content?: string } };
		rawText = data.message?.content;
	} else if (provider === "openrouter" || provider === "qwen") {
		const key =
			provider === "openrouter"
				? process.env.AI_OPENROUTER_API_KEY?.trim()
				: process.env.AI_QWEN_API_KEY?.trim();
		const url =
			provider === "openrouter"
				? "https://openrouter.ai/api/v1/chat/completions"
				: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions";
		if (!key) throw Error("provider_unconfigured");
		const data = (await postJson(
			url,
			{ Authorization: `Bearer ${key}` },
			{
				model,
				temperature: 0.2,
				max_tokens: 1200,
				response_format: { type: "json_object" },
				messages: [
					{
						role: "user",
						content: [
							{ type: "text", text: prompt },
							{
								type: "image_url",
								image_url: { url: `data:${mimeType};base64,${imageBase64}` },
							},
						],
					},
				],
			},
			fetchImpl,
		)) as {
			choices?: Array<{ message?: { content?: string } }>;
		};
		rawText = data.choices?.[0]?.message?.content;
	} else {
		throw Error("provider_unconfigured");
	}

	if (!rawText) throw Error("empty_model_output");
	return { model, parsed: JSON.parse(stripJsonFence(rawText)) };
}
