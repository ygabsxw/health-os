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

const categoryLabels: Record<AiCategory, string> = {
	recovery: "Recuperação e HRV",
	sleep: "Sono e estágios",
	training: "Treinos e carga muscular",
	nutrition: "Nutrição, água e creatina",
	habits: "Diário, cafeína e correlações",
};

const categoriesOrder: AiCategory[] = [
	"recovery",
	"sleep",
	"training",
	"nutrition",
	"habits",
];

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
	const [answer, setAnswer] = useState<AiResponse | null>(null);
	const [consentState, setConsentState] = useState<ConsentPayload | null>(null);
	const [enabled, setEnabled] = useState(false);
	const [provider, setProvider] = useState<AiProvider>("gemini");
	const [model, setModel] = useState("gemini-2.5-flash");
	const [categories, setCategories] = useState<AiCategory[]>([]);
	const [dailyLimit, setDailyLimit] = useState(12);
	const [savingConsent, setSavingConsent] = useState(false);
	const [statusNote, setStatusNote] = useState("");

	const loadConsent = useCallback(async (signal?: AbortSignal) => {
		const res = await fetch("/api/ai/consent", { cache: "no-store", signal });
		if (res.status === 401) {
			window.location.replace("/");
			return;
		}
		if (!res.ok) throw Error();
		const payload: ConsentPayload = await res.json();
		if (signal?.aborted) return;
		setConsentState(payload);
		setEnabled(payload.consent.enabled);
		const nextProvider = payload.consent.provider ?? "gemini";
		setProvider(nextProvider);
		const fallbackModel =
			payload.providers.find((p) => p.id === nextProvider)?.defaultModel ??
			"gemini-2.5-flash";
		setModel(payload.consent.model ?? fallbackModel);
		setCategories(payload.consent.categories);
		setDailyLimit(payload.consent.dailyLimit);
	}, []);

	const loadBriefing = useCallback(
		async (refresh = false, signal?: AbortSignal) => {
			setBriefingBusy(true);
			try {
				const res = await fetch(
					refresh ? "/api/ai/briefing?refresh=1" : "/api/ai/briefing",
					{ cache: "no-store", signal },
				);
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
		void loadConsent(controller.signal).catch(() => {
			if (!controller.signal.aborted) {
				setStatusNote("Não foi possível carregar as preferências de IA.");
			}
		});
		return () => controller.abort();
	}, [loadBriefing, loadConsent]);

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
				body: JSON.stringify({ question: trimmed, days }),
			});
			if (res.status === 401) {
				window.location.replace("/");
				return;
			}
			if (!res.ok) throw Error();
			const payload: AiResponse = await res.json();
			setAnswer(payload);
			await loadConsent();
		} catch {
			setStatusNote("Não foi possível processar a pergunta agora.");
		} finally {
			setCoachBusy(false);
		}
	}

	async function submitConsent(
		revoke = false,
		override?: {
			enabled?: boolean;
			provider?: AiProvider;
			model?: string;
			categories?: AiCategory[];
		},
	) {
		if (!consentState?.canSave) return;
		setSavingConsent(true);
		setStatusNote("");
		const nextEnabled = override?.enabled ?? enabled;
		const nextProvider = override?.provider ?? provider;
		const nextModel = override?.model ?? model;
		const nextCategories = override?.categories ?? categories;
		try {
			const body = revoke
				? {
						previous: consentState.consent.revision,
						enabled: false,
						provider: null,
						model: null,
						categories: [],
						dailyLimit,
					}
				: {
						previous: consentState.consent.revision,
						enabled: nextEnabled,
						provider: nextEnabled ? nextProvider : null,
						model: nextEnabled ? nextModel.trim() || null : null,
						categories: nextEnabled ? nextCategories : [],
						dailyLimit,
					};
			const res = await fetch("/api/ai/consent", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
			});
			if (res.status === 401) {
				window.location.replace("/");
				return;
			}
			if (res.status === 409) {
				setStatusNote(
					"O consentimento foi atualizado em outra aba. Recarregue antes de salvar.",
				);
				await loadConsent();
				return;
			}
			if (!res.ok) throw Error();
			await loadConsent();
			await loadBriefing(true);
			setStatusNote(
				revoke
					? "Consentimento revogado imediatamente. Nenhum dado será enviado para IA externa."
					: override?.provider
						? `Modelo ativo alterado para ${override.provider} (${nextModel}).`
						: "Preferências de IA salvas.",
			);
		} catch {
			setStatusNote("Não foi possível salvar o consentimento de IA.");
		} finally {
			setSavingConsent(false);
		}
	}

	function handleProviderChange(next: AiProvider) {
		setProvider(next);
		const desc = consentState?.providers.find((p) => p.id === next);
		const nextModel = desc?.defaultModel ?? model;
		if (desc) setModel(nextModel);
		if (consentState?.canSave && (enabled || consentState.consent.enabled)) {
			const cats = categories.length ? categories : categoriesOrder;
			if (!categories.length) setCategories(cats);
			setEnabled(true);
			void submitConsent(false, {
				enabled: true,
				provider: next,
				model: nextModel,
				categories: cats,
			});
		}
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
						onClick={() => void loadBriefing(true)}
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
					{consentState?.consent.enabled
						? `Modelo ativo no chat: ${consentState.consent.provider} (${consentState.consent.model ?? model}). Troque abaixo a qualquer momento.`
						: "Modo determinístico local ativo. Ative uma IA abaixo se quiser usar modelos externos."}
				</p>
				{consentState && (
					<div className="controls">
						<label>
							Provedor no chat
							<select
								value={provider}
								disabled={!consentState.canSave || savingConsent}
								onChange={(e) =>
									handleProviderChange(e.target.value as AiProvider)
								}
							>
								{consentState.providers.map((item) => (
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
								disabled={!consentState.canSave || savingConsent}
								onChange={(e) => setModel(e.target.value)}
							/>
						</label>
					</div>
				)}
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

			{answer && <AiResultBlock title="Resposta do Coach" result={answer} />}

			<details className="nutrition-card">
				<summary>
					<strong>Privacidade, consentimento e auditoria</strong>{" "}
					{consentState
						? `(${consentState.consent.enabled ? `IA ativa · ${consentState.usedToday}/${consentState.consent.dailyLimit} hoje` : "Desativado · zero egress"})`
						: ""}
				</summary>
				<p>
					Você só precisa autorizar uma vez; depois basta trocar o provedor no
					seletor do chat acima. Prompts nunca são armazenados na auditoria.
				</p>
				{consentState && (
					<>
						<p>
							Uso de IA hoje: <strong>{consentState.usedToday}</strong> /{" "}
							{consentState.consent.dailyLimit} chamadas · Revisão{" "}
							{consentState.consent.revision}
						</p>
						<label className="coach-check">
							<input
								className="warmup"
								type="checkbox"
								checked={enabled}
								disabled={!consentState.canSave || savingConsent}
								onChange={(e) => setEnabled(e.target.checked)}
							/>
							Autorizar envio restrito para provedor de IA externo
						</label>
						<div className="controls">
							<label>
								Provedor
								<select
									value={provider}
									disabled={!consentState.canSave || savingConsent}
									onChange={(e) =>
										handleProviderChange(e.target.value as AiProvider)
									}
								>
									{consentState.providers.map((item) => (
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
								Modelo
								<input
									type="text"
									maxLength={80}
									value={model}
									disabled={!consentState.canSave || savingConsent}
									onChange={(e) => setModel(e.target.value)}
								/>
							</label>
							<label>
								Limite diário (1–30)
								<input
									type="number"
									min={1}
									max={30}
									value={dailyLimit}
									disabled={!consentState.canSave || savingConsent}
									onChange={(e) => {
										const v = Number(e.target.value);
										if (Number.isFinite(v))
											setDailyLimit(Math.max(1, Math.min(30, Math.round(v))));
									}}
								/>
							</label>
						</div>
						<fieldset disabled={!consentState.canSave || savingConsent}>
							<legend>Categorias autorizadas para leitura pela IA</legend>
							<div className="coach-categories">
								{categoriesOrder.map((cat) => (
									<label key={cat} className="coach-check">
										<input
											className="warmup"
											type="checkbox"
											checked={categories.includes(cat)}
											onChange={(e) =>
												setCategories((prev) =>
													e.target.checked
														? [...new Set([...prev, cat])]
														: prev.filter((item) => item !== cat),
												)
											}
										/>
										{categoryLabels[cat]}
									</label>
								))}
							</div>
						</fieldset>
						<div className="actions">
							<button
								type="button"
								className="primary"
								disabled={!consentState.canSave || savingConsent}
								onClick={() => void submitConsent(false)}
							>
								Salvar consentimento
							</button>
							<button
								type="button"
								disabled={!consentState.canSave || savingConsent}
								onClick={() => void submitConsent(true)}
							>
								Revogar agora
							</button>
						</div>
						{!consentState.ready && (
							<p>
								Migração <code>009_ai.sql</code> pendente no banco; operando no
								modo determinístico local.
							</p>
						)}
						{consentState.recentEvents.length > 0 && (
							<div className="insights-table">
								<h3>Auditoria recente (sem prompts)</h3>
								<table>
									<thead>
										<tr>
											<th>Tipo</th>
											<th>Provedor</th>
											<th>Categorias</th>
											<th>Status</th>
										</tr>
									</thead>
									<tbody>
										{consentState.recentEvents.map((ev) => (
											<tr key={ev.id}>
												<td>{ev.kind}</td>
												<td>{ev.provider}</td>
												<td>{ev.categories.join(", ") || "—"}</td>
												<td>{ev.status}</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						)}
					</>
				)}
			</details>
		</section>
	);
}
