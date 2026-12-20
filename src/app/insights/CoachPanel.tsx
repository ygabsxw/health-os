"use client";

import { useCallback, useEffect, useState } from "react";
import type { ProviderDescriptor } from "@/ai/providers";
import type {
	AiAuditEvent,
	AiCategory,
	AiConsentState,
	AiProvider,
	AiResponse,
} from "@/validation/ai";

type ConsentPayload = {
	ready: boolean;
	canSave: boolean;
	consent: AiConsentState;
	usedToday: number;
	recentEvents: AiAuditEvent[];
	providers: ProviderDescriptor[];
};

const topics = [
	[
		"recuperacao",
		"Recuperação",
		"/?view=recovery",
		"Como está minha recuperação e prontidão hoje?",
	],
	[
		"sono",
		"Sono",
		"/?view=sleep",
		"Qual a tendência do meu sono nos últimos dias?",
	],
	[
		"treino",
		"Treinos",
		"/treinos#musculos",
		"Que grupos musculares acumulam mais carga esta semana?",
	],
	[
		"energia",
		"Energia",
		"/energia",
		"Como variou minha energia em relação ao sono?",
	],
	[
		"nutricao",
		"Alimentação",
		"/nutricao",
		"Como estão meus registros de refeições e proteína?",
	],
	[
		"habitos",
		"Hábitos",
		"/journal#impact",
		"Que hábitos acompanham meus dias com mais disposição?",
	],
] as const;

function AiResultBlock({
	title,
	result,
}: {
	title: string;
	result: AiResponse;
}) {
	const topic = topics.find((t) => t[3] === title);
	return (
		<article className="nutrition-card">
			<div className="coach-head">
				<h3>{title}</h3>
				<span className="coach-badge">
					{result.mode === "ai" ? `IA · ${result.provider} ` : "Análise local"}
				</span>
			</div>
			<p className="diary-text">{result.summary}</p>
			{result.facts.length > 0 && (
				<details>
					<summary>Dados usados na resposta</summary>
					<ul className="coach-list">
						{result.facts.map((fact) => (
							<li key={`${fact.date}-${fact.source}-${fact.statement}`}>
								<span>{fact.statement}</span>
								<small>
									{fact.source} · {fact.date}
								</small>
							</li>
						))}
					</ul>
				</details>
			)}
			{result.hypotheses.length > 0 && (
				<>
					<h4>Hipóteses</h4>
					<ul className="coach-list">
						{result.hypotheses.map((item) => (
							<li key={`${item.basis}-${item.statement}`}>
								<span>{item.statement}</span>
								<small>{item.basis}</small>
							</li>
						))}
					</ul>
				</>
			)}
			{result.actions.length > 0 && (
				<>
					<h4>Ações sugeridas</h4>
					<ul className="coach-list">
						{result.actions.map((action) => (
							<li key={action}>
								<span>→ {action}</span>
							</li>
						))}
					</ul>
				</>
			)}
			{topic && (
				<a className="coachLink" href={topic[2]}>
					Ver {topic[1]} ↗
				</a>
			)}
			<details>
				<summary>Como foi feita a análise</summary>
				<small>
					{result.mode === "ai" && `${result.model} · `}Ferramentas:{" "}
					{result.toolsUsed.length ? result.toolsUsed.join(", ") : "nenhuma"}
					{result.quota
						? ` · Cota IA hoje: ${result.quota.usedToday}/${result.quota.limit}`
						: ""}
					{result.fallbackReason ? ` · Motivo: ${result.fallbackReason}` : ""}
				</small>
			</details>
			<p>
				<small>{result.disclaimer}</small>
			</p>
		</article>
	);
}

export function CoachPanel({ today }: { today: string }) {
	const [briefing, setBriefing] = useState<AiResponse | null>(null);
	const [briefingBusy, setBriefingBusy] = useState(true);
	const [question, setQuestion] = useState("");
	const [days, setDays] = useState<7 | 14 | 30>(14);
	const [coachBusy, setCoachBusy] = useState(false);
	const [coachStage, setCoachStage] = useState("");
	const [threadId, setThreadId] = useState<string | undefined>(undefined);
	const [history, setHistory] = useState<
		{ id: string; question: string; result: AiResponse }[]
	>([]);
	const [consent, setConsent] = useState<AiConsentState | null>(null);
	const [canSave, setCanSave] = useState(false);
	const [categories, setCategories] = useState<AiCategory[]>([]);
	const [fallbackProviders, setFallbackProviders] = useState<AiProvider[]>([]);
	const [saving, setSaving] = useState(false);
	async function authorize(enabled: boolean) {
		if (!consent) return;
		setSaving(true);
		try {
			const r = await fetch("/api/ai/consent", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					previous: consent.revision,
					enabled,
					provider: enabled ? provider : null,
					model: enabled ? model : null,
					categories: enabled ? categories : [],
					dailyLimit,
					fallbackProviders: enabled ? fallbackProviders : [],
				}),
			});
			if (r.status === 401) {
				window.location.replace("/");
				return;
			}
			if (!r.ok) throw Error();
			await loadMeta();
			setStatusNote(
				enabled
					? "Autorização salva."
					: "Autorização revogada. Respostas locais ativas.",
			);
		} catch {
			setStatusNote(
				"Não foi possível salvar. Atualize a página e confira sua autorização.",
			);
		} finally {
			setSaving(false);
		}
	}
	const [providers, setProviders] = useState<ProviderDescriptor[]>([]);
	const [provider, setProvider] = useState<AiProvider>("gemini");
	const [model, setModel] = useState("gemini-2.5-flash");
	const [usedToday, setUsedToday] = useState(0);
	const [dailyLimit, setDailyLimit] = useState(12);
	const [recentEvents, setRecentEvents] = useState<AiAuditEvent[]>([]);
	const [statusNote, setStatusNote] = useState("");

	const loadMeta = useCallback(async (signal?: AbortSignal) => {
		const res = await fetch("/api/ai/consent", { cache: "no-store", signal });
		if (res.status === 401) {
			window.location.replace("/");
			return;
		}
		if (!res.ok) throw Error();
		const payload: ConsentPayload = await res.json();
		if (signal?.aborted) return;
		setConsent(payload.consent);
		setCategories(payload.consent.categories);
		setFallbackProviders(payload.consent.fallbackProviders ?? []);
		setCanSave(payload.canSave);
		setProviders(payload.providers);
		setUsedToday(payload.usedToday);
		setDailyLimit(payload.consent.dailyLimit);
		setRecentEvents(payload.recentEvents);
		const firstConfigured =
			payload.providers.find((p) => p.configured)?.id ?? "gemini";
		const activeProvider =
			payload.consent.provider &&
			payload.providers.some(
				(p) => p.id === payload.consent.provider && p.configured,
			)
				? payload.consent.provider
				: firstConfigured;
		setProvider(activeProvider);
		const defaultMod =
			payload.providers.find((p) => p.id === activeProvider)?.defaultModel ??
			"gemini-2.5-flash";
		setModel(
			payload.consent.provider === activeProvider && payload.consent.model
				? payload.consent.model
				: defaultMod,
		);
	}, []);

	const loadBriefing = useCallback(
		async (
			refresh = false,
			signal?: AbortSignal,
			selectedProvider?: AiProvider,
			selectedModel?: string,
		) => {
			setBriefingBusy(true);
			try {
				const params = new URLSearchParams();
				if (refresh) params.set("refresh", "1");
				if (selectedProvider) params.set("provider", selectedProvider);
				if (selectedModel?.trim()) params.set("model", selectedModel.trim());
				const qs = params.toString();
				const res = await fetch(`/api/ai/briefing${qs ? `?${qs}` : ""}`, {
					cache: "no-store",
					signal,
				});
				if (res.status === 401) {
					window.location.replace("/");
					return;
				}
				if (!res.ok) throw Error();
				const payload: AiResponse = await res.json();
				if (!signal?.aborted) setBriefing(payload);
			} catch {
				if (!signal?.aborted) {
					setStatusNote("Não foi possível carregar o briefing diário.");
				}
			} finally {
				if (!signal?.aborted) setBriefingBusy(false);
			}
		},
		[],
	);

	useEffect(() => {
		const controller = new AbortController();
		void loadBriefing(false, controller.signal);
		void loadMeta(controller.signal).catch(() => {
			if (!controller.signal.aborted) {
				setStatusNote("Não foi possível carregar a lista de provedores.");
			}
		});
		void fetch("/api/ai/coach", {
			cache: "no-store",
			signal: controller.signal,
		})
			.then(async (res) => {
				if (res.status === 401) {
					window.location.replace("/");
					return;
				}
				if (!res.ok) return;
				const data = (await res.json()) as {
					threadId: string | null;
					messages: Array<{
						id: string;
						role: "user" | "assistant";
						content: string;
						response: AiResponse | null;
					}>;
				};
				if (controller.signal.aborted) return;
				if (data.threadId) setThreadId(data.threadId);
				const pairs: { id: string; question: string; result: AiResponse }[] =
					[];
				for (let i = 0; i < data.messages.length; i++) {
					const m = data.messages[i];
					const next = data.messages[i + 1];
					if (
						m?.role === "user" &&
						next?.role === "assistant" &&
						next.response
					) {
						pairs.unshift({
							id: next.id,
							question: m.content,
							result: next.response,
						});
						i++;
					}
				}
				if (pairs.length) setHistory(pairs.slice(0, 30));
			})
			.catch(() => {});
		return () => controller.abort();
	}, [loadBriefing, loadMeta]);

	useEffect(() => {
		const id = new URLSearchParams(location.search).get("topic");
		const topic = topics.find((t) => t[0] === id);
		if (topic) setQuestion(topic[3]);
	}, []);
	async function clearConversation() {
		if (!window.confirm("Excluir as mensagens desta conversa da sua conta?"))
			return;
		setCoachBusy(true);
		try {
			const response = await fetch("/api/ai/coach", { method: "DELETE" });
			if (!response.ok) throw Error();
			setHistory([]);
			setThreadId(undefined);
			setStatusNote("Conversa excluída.");
		} catch {
			setStatusNote("Não foi possível excluir a conversa. Tente de novo.");
		} finally {
			setCoachBusy(false);
		}
	}

	async function askCoach(event: React.FormEvent) {
		event.preventDefault();
		const trimmed = question.trim();
		if (trimmed.length < 3) {
			setStatusNote("Escreva uma pergunta com pelo menos 3 caracteres.");
			return;
		}
		setCoachBusy(true);
		setCoachStage("Coletando seus dados…");
		setStatusNote("");
		try {
			const res = await fetch("/api/ai/coach", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Accept: "text/event-stream",
				},
				body: JSON.stringify({
					question: trimmed,
					days,
					provider,
					stream: true,
					...(threadId ? { threadId } : {}),
					...(model.trim() ? { model: model.trim() } : {}),
				}),
			});
			if (res.status === 401) {
				window.location.replace("/");
				return;
			}
			if (!res.ok) throw Error();
			let payload: (AiResponse & { threadId?: string }) | null = null;
			const ctype = res.headers.get("content-type") ?? "";
			if (ctype.includes("text/event-stream") && res.body) {
				const reader = res.body.getReader();
				const decoder = new TextDecoder();
				let buf = "";
				while (true) {
					const { done, value } = await reader.read();
					if (done) break;
					buf += decoder.decode(value, { stream: true });
					const chunks = buf.split("\n\n");
					buf = chunks.pop() ?? "";
					for (const chunk of chunks) {
						const eventMatch = /^event:\s*(\S+)/m.exec(chunk);
						const dataMatch = /^data:\s*(.+)$/m.exec(chunk);
						if (!eventMatch || !dataMatch) continue;
						const parsed = JSON.parse(dataMatch[1] ?? "{}") as Record<
							string,
							unknown
						>;
						if (eventMatch[1] === "status") {
							setCoachStage(
								parsed.stage === "consultando_modelo"
									? `Consultando ${String(parsed.provider ?? provider)}…`
									: "Coletando seus dados…",
							);
						} else if (eventMatch[1] === "result") {
							payload = parsed as unknown as AiResponse & { threadId?: string };
						} else if (eventMatch[1] === "error") {
							throw Error();
						}
					}
				}
			} else {
				payload = (await res.json()) as AiResponse & { threadId?: string };
			}
			if (!payload) throw Error();
			if (payload.threadId) setThreadId(payload.threadId);
			setHistory((old) =>
				[
					{ id: crypto.randomUUID(), question: trimmed, result: payload },
					...old,
				].slice(0, 30),
			);
			setQuestion("");
			requestAnimationFrame(() =>
				document
					.getElementById("coachHistory")
					?.scrollIntoView({ block: "start" }),
			);
			if (payload.quota) {
				setUsedToday(payload.quota.usedToday);
				setDailyLimit(payload.quota.limit);
			}
		} catch {
			setStatusNote("Não foi possível processar a pergunta agora.");
		} finally {
			setCoachBusy(false);
			setCoachStage("");
		}
	}

	function handleProviderChange(next: AiProvider) {
		setProvider(next);
		const desc = providers.find((p) => p.id === next);
		if (desc) setModel(desc.defaultModel);
	}

	return (
		<section className="coach-stack assistantView">
			{statusNote && <p role="status">{statusNote}</p>}

			<form className="nutrition-card" onSubmit={(e) => void askCoach(e)}>
				<h2>O que você quer entender?</h2>
				<p>
					{consent?.enabled
						? `IA autorizada · ${consent.provider}`
						: "Modo local"}{" "}
					· Consultas de IA hoje <strong>{usedToday}</strong>/{dailyLimit}
				</p>
				<details>
					<summary>
						Privacidade e modelo (
						{consent?.enabled ? `ativa · ${consent.provider}` : "modo local"})
					</summary>
					{providers.length > 0 && (
						<div className="controls">
							<label>
								Provedor no chat
								<select
									value={provider}
									onChange={(e) =>
										handleProviderChange(e.target.value as AiProvider)
									}
								>
									{providers.map((item) => (
										<option key={item.id} value={item.id}>
											{item.label} (
											{item.configured
												? "configurado"
												: "sem chave no servidor"}
											)
										</option>
									))}
								</select>
							</label>
							<label>
								Modelo ativo
								<input
									type="text"
									maxLength={80}
									value={model}
									onChange={(e) => setModel(e.target.value)}
								/>
							</label>
						</div>
					)}
					<fieldset disabled={!canSave || saving}>
						<legend>
							{consent?.enabled
								? `Autorização ativa · ${consent.provider}`
								: "Modo local · nenhum provedor autorizado"}
						</legend>
						<p>
							Ao autorizar, o provedor recebe a pergunta e os resumos das
							categorias marcadas. Fotos também exigem confirmação individual.
							Gemini gratuito fica bloqueado.
						</p>
						<div className="controls">
							{(
								[
									"recovery",
									"training",
									"habits",
									"sleep",
									"nutrition",
								] as const
							).map((k) => (
								<label key={k}>
									<input
										type="checkbox"
										checked={categories.includes(k)}
										onChange={() =>
											setCategories((prev) =>
												prev.includes(k)
													? prev.filter((x) => x !== k)
													: [...prev, k],
											)
										}
									/>
									{
										{
											recovery: "Recuperação e energia",
											training: "Treino",
											habits: "Hábitos",
											sleep: "Sono",
											nutrition: "Nutrição",
										}[k]
									}
								</label>
							))}
						</div>
						{providers.filter((p) => p.configured && p.id !== provider).length >
							0 && (
							<div className="controls">
								<span>Fallback automático:</span>
								{providers
									.filter((p) => p.configured && p.id !== provider)
									.map((p) => (
										<label key={p.id}>
											<input
												type="checkbox"
												checked={fallbackProviders.includes(p.id)}
												onChange={() =>
													setFallbackProviders((prev) =>
														prev.includes(p.id)
															? prev.filter((x) => x !== p.id)
															: [...prev, p.id],
													)
												}
											/>
											{p.label}
										</label>
									))}
							</div>
						)}
						<div className="controls">
							<label>
								Limite diário
								<input
									type="number"
									min={1}
									max={30}
									value={dailyLimit}
									onChange={(e) => setDailyLimit(Number(e.target.value))}
								/>
							</label>
							<button
								type="button"
								disabled={
									!categories.length ||
									!providers.find((p) => p.id === provider)?.configured
								}
								onClick={() => void authorize(true)}
							>
								Autorizar seleção
							</button>
							<button
								type="button"
								disabled={!consent?.enabled}
								onClick={() => void authorize(false)}
							>
								Revogar autorização
							</button>
						</div>
					</fieldset>
				</details>
				<div className="actions coach-prompts">
					{topics.map(([id, label, , item]) => (
						<button
							type="button"
							key={id}
							disabled={coachBusy}
							aria-pressed={question === item}
							onClick={() => setQuestion(item)}
						>
							{label}
						</button>
					))}
				</div>
				<label>
					Pergunta
					<textarea
						rows={3}
						maxLength={600}
						disabled={coachBusy}
						value={question}
						onChange={(e) => setQuestion(e.target.value)}
						placeholder="Ex.: Como está meu equilíbrio entre treino e sono nesta semana?"
					/>
				</label>
				<div className="controls">
					<label>
						Janela de análise
						<select
							value={days}
							onChange={(e) => {
								const v = Number(e.target.value);
								setDays(v === 30 ? 30 : v === 7 ? 7 : 14);
							}}
						>
							<option value={7}>7 dias</option>
							<option value={14}>14 dias</option>
							<option value={30}>30 dias</option>
						</select>
					</label>
					<button className="primary" type="submit" disabled={coachBusy}>
						{coachBusy ? coachStage || "Analisando…" : "Perguntar"}
					</button>
				</div>
			</form>

			{history.length > 0 && (
				<div id="coachHistory">
					<div className="coach-head">
						<p>Sua conversa</p>
						<button
							type="button"
							disabled={coachBusy}
							onClick={() => void clearConversation()}
						>
							Limpar conversa
						</button>
					</div>
					{history.map(({ id, question, result }) => (
						<AiResultBlock key={id} title={question} result={result} />
					))}
				</div>
			)}
			<details className="nutrition-card">
				<summary>Resumo diário</summary>
				<div>
					<div className="coach-head">
						<h2>Briefing de {today}</h2>
						<button
							type="button"
							disabled={briefingBusy}
							onClick={() =>
								void loadBriefing(true, undefined, provider, model)
							}
						>
							{briefingBusy ? "Atualizando…" : "Atualizar briefing"}
						</button>
					</div>
					{briefing ? (
						<AiResultBlock title="Resumo diário" result={briefing} />
					) : (
						<p>Carregando briefing…</p>
					)}
				</div>
			</details>
			{recentEvents.length > 0 && (
				<details className="nutrition-card">
					<summary>Histórico recente de chamadas (sem prompts)</summary>
					<div className="insights-table">
						<table>
							<thead>
								<tr>
									<th>Tipo</th>
									<th>Provedor</th>
									<th>Status</th>
								</tr>
							</thead>
							<tbody>
								{recentEvents.map((ev) => (
									<tr key={ev.id}>
										<td>{ev.kind}</td>
										<td>{ev.provider}</td>
										<td>{ev.status}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</details>
			)}
		</section>
	);
}
