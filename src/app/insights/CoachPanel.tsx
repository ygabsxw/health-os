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

const quickQuestions = [
	"Como está minha recuperação e prontidão hoje?",
	"Qual a tendência do meu sono nos últimos dias?",
	"Que grupos musculares acumulam mais carga esta semana?",
];

function AiResultBlock({
	title,
	result,
}: {
	title: string;
	result: AiResponse;
}) {
	return (
		<article className="nutrition-card">
			<div className="coach-head">
				<h3>{title}</h3>
				<span className="coach-badge">
					{result.mode === "ai"
						? `IA · ${result.provider} (${result.model})`
						: "Determinístico local"}
				</span>
			</div>
			<p className="diary-text">{result.summary}</p>
			{result.facts.length > 0 && (
				<>
					<h4>Fatos verificados</h4>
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
				</>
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
			<p>
				<small>
					Ferramentas:{" "}
					{result.toolsUsed.length ? result.toolsUsed.join(", ") : "nenhuma"}
					{result.quota
						? ` · Cota IA hoje: ${result.quota.usedToday}/${result.quota.limit}`
						: ""}
					{result.fallbackReason ? ` · Motivo: ${result.fallbackReason}` : ""}
				</small>
			</p>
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
	const [history, setHistory] = useState<
		{ id: string; question: string; result: AiResponse }[]
	>([]);
	const [consent, setConsent] = useState<AiConsentState | null>(null);
	const [canSave, setCanSave] = useState(false);
	const [categories, setCategories] = useState<AiCategory[]>([]);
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
				}),
			});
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
		return () => controller.abort();
	}, [loadBriefing, loadMeta]);

	async function askCoach(event: React.FormEvent) {
		event.preventDefault();
		const trimmed = question.trim();
		if (trimmed.length < 3) {
			setStatusNote("Escreva uma pergunta com pelo menos 3 caracteres.");
			return;
		}
		setCoachBusy(true);
		setStatusNote("");
		try {
			const res = await fetch("/api/ai/coach", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					question: trimmed,
					days,
					provider,
					...(model.trim() ? { model: model.trim() } : {}),
				}),
			});
			if (res.status === 401) {
				window.location.replace("/");
				return;
			}
			if (!res.ok) throw Error();
			const payload: AiResponse = await res.json();
			setHistory((old) =>
				[
					{ id: crypto.randomUUID(), question: trimmed, result: payload },
					...old,
				].slice(0, 30),
			);
			setQuestion("");
			if (payload.quota) {
				setUsedToday(payload.quota.usedToday);
				setDailyLimit(payload.quota.limit);
			}
		} catch {
			setStatusNote("Não foi possível processar a pergunta agora.");
		} finally {
			setCoachBusy(false);
		}
	}

	function handleProviderChange(next: AiProvider) {
		setProvider(next);
		const desc = providers.find((p) => p.id === next);
		if (desc) setModel(desc.defaultModel);
	}

	return (
		<section className="coach-stack">
			{statusNote && <p role="status">{statusNote}</p>}

			<div>
				<div className="coach-head">
					<h2>Briefing de {today}</h2>
					<button
						type="button"
						disabled={briefingBusy}
						onClick={() => void loadBriefing(true, undefined, provider, model)}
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

			<form className="nutrition-card" onSubmit={(e) => void askCoach(e)}>
				<h2>Perguntar ao AI Coach</h2>
				<p>
					Modelo selecionado: <strong>{provider}</strong> ({model}) · Uso hoje:{" "}
					<strong>{usedToday}</strong>/{dailyLimit}
				</p>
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
										{item.configured ? "configurado" : "sem chave no servidor"})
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
							["recovery", "training", "habits", "sleep", "nutrition"] as const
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
				<div className="actions coach-prompts">
					{quickQuestions.map((item) => (
						<button type="button" key={item} onClick={() => setQuestion(item)}>
							{item}
						</button>
					))}
				</div>
				<label>
					Pergunta
					<textarea
						rows={3}
						maxLength={600}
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
						{coachBusy ? "Analisando…" : "Perguntar ao Coach"}
					</button>
				</div>
			</form>

			{history.length > 0 && (
				<>
					<div className="coach-head">
						<p>
							Conversa privada desta aba · até 30 respostas, descartadas ao sair
							da tela.
						</p>
						<button type="button" onClick={() => setHistory([])}>
							Apagar conversa
						</button>
					</div>
					{history.map(({ id, question, result }) => (
						<AiResultBlock key={id} title={question} result={result} />
					))}
				</>
			)}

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
