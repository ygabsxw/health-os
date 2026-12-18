"use client";

import { useCallback, useEffect, useState } from "react";
import type { Status } from "@/db/records";
import { shift } from "@/engines/contracts";
import { parseAppleHealthMetricsXml } from "@/integrations/apple-xml";
import type { AiConsentState } from "@/validation/ai";
import type {
	BodyMeasurement,
	TokenMetadata,
	UserSettingsState,
} from "@/validation/settings";

type Tab = "profile" | "body" | "sources" | "privacy";

type SettingsPayload = {
	ready: boolean;
	canSave: boolean;
	settings: UserSettingsState;
	measurements: BodyMeasurement[];
	tokens: TokenMetadata[];
	sources: Status[];
	aiConsent: AiConsentState;
	garminEnabled: boolean;
};

export function Settings({ today }: { today: string }) {
	const [tab, setTab] = useState<Tab>("profile");
	const [payload, setPayload] = useState<SettingsPayload | null>(null);
	const [loading, setLoading] = useState(true);
	const [busy, setBusy] = useState(false);
	const [notice, setNotice] = useState("");

	// Profile form state
	const [displayName, setDisplayName] = useState("");
	const [units, setUnits] = useState<"metric" | "imperial">("metric");
	const [sleepMinutes, setSleepMinutes] = useState(465);
	const [waterMl, setWaterMl] = useState(2500);
	const [creatineG, setCreatineG] = useState(5);
	const [caloriesKcal, setCaloriesKcal] = useState("");
	const [maxHr, setMaxHr] = useState("");
	const [discardMealPhotos, setDiscardMealPhotos] = useState(true);
	const [shareDiagnostics, setShareDiagnostics] = useState(false);

	// Body measurement state
	const [measuredAt, setMeasuredAt] = useState(today);
	const [weightKg, setWeightKg] = useState("");
	const [bodyFatPct, setBodyFatPct] = useState("");
	const [waistCm, setWaistCm] = useState("");
	const [note, setNote] = useState("");

	// Apple XML import state
	const [xmlFile, setXmlFile] = useState<File | null>(null);
	const [xmlRange, setXmlRange] = useState<"30" | "90" | "365" | "all">("90");
	const [onlyWatch, setOnlyWatch] = useState(true);
	const [importingXml, setImportingXml] = useState(false);
	const [xmlProgress, setXmlProgress] = useState("");

	const load = useCallback(async (signal?: AbortSignal) => {
		setLoading(true);
		try {
			const res = await fetch("/api/settings", {
				cache: "no-store",
				signal,
			});
			if (res.status === 401) {
				window.location.replace("/");
				return;
			}
			if (!res.ok) throw Error();
			const data: SettingsPayload = await res.json();
			if (signal?.aborted) return;
			setPayload(data);
			setDisplayName(data.settings.displayName);
			setUnits(data.settings.units);
			setSleepMinutes(data.settings.goals.sleepMinutes);
			setWaterMl(data.settings.goals.waterMl);
			setCreatineG(data.settings.goals.creatineG);
			setCaloriesKcal(
				data.settings.goals.caloriesKcal !== null
					? String(data.settings.goals.caloriesKcal)
					: "",
			);
			setMaxHr(
				data.settings.goals.maxHr !== null
					? String(data.settings.goals.maxHr)
					: "",
			);
			setDiscardMealPhotos(data.settings.privacy.discardMealPhotos);
			setShareDiagnostics(data.settings.privacy.shareDiagnostics);
		} catch {
			if (!signal?.aborted) {
				setNotice("Não foi possível carregar as configurações.");
			}
		} finally {
			if (!signal?.aborted) setLoading(false);
		}
	}, []);

	useEffect(() => {
		const controller = new AbortController();
		void load(controller.signal);
		return () => controller.abort();
	}, [load]);

	async function saveProfile(event: React.FormEvent) {
		event.preventDefault();
		if (!payload?.canSave) return;
		setBusy(true);
		setNotice("");
		try {
			const res = await fetch("/api/settings", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					kind: "settings",
					previous: payload.settings.revision,
					value: {
						displayName,
						units,
						goals: {
							sleepMinutes,
							waterMl,
							creatineG,
							caloriesKcal: caloriesKcal ? Number(caloriesKcal) : null,
							maxHr: maxHr ? Number(maxHr) : null,
						},
						privacy: {
							shareDiagnostics,
							discardMealPhotos,
						},
					},
				}),
			});
			if (res.status === 401) {
				window.location.replace("/");
				return;
			}
			if (res.status === 409) {
				setNotice("Configurações atualizadas em outra aba. Recarregando…");
				await load();
				return;
			}
			if (!res.ok) throw Error();
			await load();
			setNotice("Preferências e metas salvas.");
		} catch {
			setNotice("Confira os valores e tente salvar novamente.");
		} finally {
			setBusy(false);
		}
	}

	async function saveMeasurement(event: React.FormEvent) {
		event.preventDefault();
		if (!payload?.canSave) return;
		if (!weightKg && !bodyFatPct && !waistCm) {
			setNotice("Informe ao menos peso, gordura corporal ou cintura.");
			return;
		}
		setBusy(true);
		setNotice("");
		try {
			const res = await fetch("/api/settings", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					kind: "measurement",
					id: crypto.randomUUID(),
					measuredAt,
					weightKg: weightKg ? Number(weightKg) : null,
					bodyFatPct: bodyFatPct ? Number(bodyFatPct) : null,
					waistCm: waistCm ? Number(waistCm) : null,
					note,
				}),
			});
			if (res.status === 401) {
				window.location.replace("/");
				return;
			}
			if (!res.ok) throw Error();
			setWeightKg("");
			setBodyFatPct("");
			setWaistCm("");
			setNote("");
			await load();
			setNotice("Medição registrada.");
		} catch {
			setNotice("Não foi possível registrar a medição.");
		} finally {
			setBusy(false);
		}
	}

	async function runAppleXmlImport() {
		if (!xmlFile || importingXml) return;
		setImportingXml(true);
		setNotice("");
		setXmlProgress("Lendo export.xml em streaming no navegador…");
		try {
			const fromDay =
				xmlRange === "all" ? undefined : shift(today, -Number(xmlRange));
			const parsed = await parseAppleHealthMetricsXml(xmlFile, {
				fromDay,
				onlyWatch,
			});
			if (!parsed.records.length) {
				setXmlProgress(
					`Nenhuma amostra compatível encontrada (${parsed.skipped} ignoradas).`,
				);
				return;
			}
			const batchSize = 200;
			const totalBatches = Math.ceil(parsed.records.length / batchSize);
			let accepted = 0;
			let duplicates = 0;
			const stamp = Date.now().toString(36);
			for (let i = 0; i < totalBatches; i++) {
				const slice = parsed.records.slice(i * batchSize, (i + 1) * batchSize);
				setXmlProgress(
					`Enviando lote ${i + 1} de ${totalBatches} (${parsed.records.length} amostras)…`,
				);
				const res = await fetch("/api/ingest/apple-health/import", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						schemaVersion: 1,
						batchId: `xml-${stamp}-${i + 1}`,
						records: slice,
					}),
				});
				if (res.status === 401) {
					window.location.replace("/");
					return;
				}
				if (!res.ok) throw Error();
				const result = (await res.json()) as {
					accepted: number;
					duplicates: number;
				};
				accepted += result.accepted;
				duplicates += result.duplicates;
			}
			setXmlProgress(
				`Importação concluída: ${accepted} novas amostras, ${duplicates} duplicadas (${parsed.skipped} ignoradas).`,
			);
			await load();
		} catch {
			setXmlProgress("Falha ao processar ou enviar o XML do Apple Saúde.");
		} finally {
			setImportingXml(false);
		}
	}

	return (
		<>
			<nav className="toggle" aria-label="Seções de configurações">
				<button
					type="button"
					aria-pressed={tab === "profile"}
					onClick={() => setTab("profile")}
				>
					Perfil e metas
				</button>
				<button
					type="button"
					aria-pressed={tab === "body"}
					onClick={() => setTab("body")}
				>
					Composição corporal
				</button>
				<button
					type="button"
					aria-pressed={tab === "sources"}
					onClick={() => setTab("sources")}
				>
					Fontes e Apple XML
				</button>
				<button
					type="button"
					aria-pressed={tab === "privacy"}
					onClick={() => setTab("privacy")}
				>
					Privacidade e exportação
				</button>
			</nav>

			<p role="status">
				{loading
					? "Carregando configurações…"
					: notice ||
						(payload?.ready
							? "Preferências privadas vinculadas à conta."
							: "Migração 010_settings.sql pendente; exibição somente leitura.")}
			</p>

			{tab === "profile" && (
				<form className="nutrition-card" onSubmit={(e) => void saveProfile(e)}>
					<fieldset disabled={busy || loading || !payload?.canSave}>
						<legend>Perfil, metas e parâmetros</legend>
						<div className="controls">
							<label>
								Nome de exibição
								<input
									type="text"
									maxLength={60}
									value={displayName}
									onChange={(e) => setDisplayName(e.target.value)}
									placeholder="Seu nome"
								/>
							</label>
							<label>
								Unidades
								<select
									value={units}
									onChange={(e) =>
										setUnits(
											e.target.value === "imperial" ? "imperial" : "metric",
										)
									}
								>
									<option value="metric">Métrico (kg, cm, kcal)</option>
									<option value="imperial">Imperial (lb, in, kcal)</option>
								</select>
							</label>
							<label>
								Meta de sono (min/noite)
								<input
									type="number"
									min={300}
									max={720}
									value={sleepMinutes}
									onChange={(e) => setSleepMinutes(Number(e.target.value))}
								/>
							</label>
							<label>
								Meta de água (mL/dia)
								<input
									type="number"
									min={500}
									max={10000}
									value={waterMl}
									onChange={(e) => setWaterMl(Number(e.target.value))}
								/>
							</label>
							<label>
								Meta de creatina (g/dia)
								<input
									type="number"
									step="0.5"
									min={0}
									max={20}
									value={creatineG}
									onChange={(e) => setCreatineG(Number(e.target.value))}
								/>
							</label>
							<label>
								Meta calórica diária (opcional)
								<input
									type="number"
									min={800}
									max={8000}
									value={caloriesKcal}
									onChange={(e) => setCaloriesKcal(e.target.value)}
									placeholder="Ex. 2400"
								/>
							</label>
							<label>
								FC máxima pessoal (opcional, bpm)
								<input
									type="number"
									min={120}
									max={230}
									value={maxHr}
									onChange={(e) => setMaxHr(e.target.value)}
									placeholder="Ex. 190"
								/>
							</label>
						</div>
						<label className="coach-check">
							<input
								className="warmup"
								type="checkbox"
								checked={discardMealPhotos}
								onChange={(e) => setDiscardMealPhotos(e.target.checked)}
							/>
							Descartar fotos de refeições imediatamente após o processamento
						</label>
						<label className="coach-check">
							<input
								className="warmup"
								type="checkbox"
								checked={shareDiagnostics}
								onChange={(e) => setShareDiagnostics(e.target.checked)}
							/>
							Registrar eventos técnicos locais sem dados pessoais
						</label>
						<div className="actions">
							<button className="primary" type="submit">
								Salvar configurações
							</button>
						</div>
					</fieldset>
				</form>
			)}

			{tab === "body" && (
				<section className="coach-stack">
					<form
						className="nutrition-card"
						onSubmit={(e) => void saveMeasurement(e)}
					>
						<fieldset disabled={busy || loading || !payload?.canSave}>
							<legend>Nova medição corporal</legend>
							<div className="controls">
								<label>
									Data
									<input
										type="date"
										min="1900-01-01"
										max={today}
										value={measuredAt}
										onChange={(e) => setMeasuredAt(e.target.value)}
									/>
								</label>
								<label>
									Peso (kg)
									<input
										type="number"
										step="0.1"
										min={20}
										max={300}
										value={weightKg}
										onChange={(e) => setWeightKg(e.target.value)}
									/>
								</label>
								<label>
									Gordura corporal (%)
									<input
										type="number"
										step="0.1"
										min={2}
										max={70}
										value={bodyFatPct}
										onChange={(e) => setBodyFatPct(e.target.value)}
									/>
								</label>
								<label>
									Cintura (cm)
									<input
										type="number"
										step="0.1"
										min={40}
										max={220}
										value={waistCm}
										onChange={(e) => setWaistCm(e.target.value)}
									/>
								</label>
							</div>
							<label>
								Observação
								<input
									type="text"
									maxLength={200}
									value={note}
									onChange={(e) => setNote(e.target.value)}
									placeholder="Ex. Em jejum pela manhã"
								/>
							</label>
							<div className="actions">
								<button className="primary" type="submit">
									Registrar medição
								</button>
							</div>
						</fieldset>
					</form>

					<section className="nutrition-card">
						<h2>Histórico corporal</h2>
						{!payload?.measurements.length ? (
							<p>Nenhuma medição registrada ainda.</p>
						) : (
							<div className="insights-table">
								<table>
									<thead>
										<tr>
											<th>Data</th>
											<th>Peso</th>
											<th>Gordura</th>
											<th>Cintura</th>
											<th>Nota</th>
										</tr>
									</thead>
									<tbody>
										{payload.measurements.map((m) => (
											<tr key={m.id}>
												<td>{m.measuredAt}</td>
												<td>
													{m.weightKg !== null ? `${m.weightKg} kg` : "—"}
												</td>
												<td>
													{m.bodyFatPct !== null ? `${m.bodyFatPct}%` : "—"}
												</td>
												<td>{m.waistCm !== null ? `${m.waistCm} cm` : "—"}</td>
												<td>{m.note || "—"}</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						)}
					</section>
				</section>
			)}

			{tab === "sources" && (
				<section className="coach-stack">
					<section className="nutrition-card">
						<h2>Fontes conectadas</h2>
						<p>
							Garmin automática:{" "}
							<strong>{payload?.garminEnabled ? "ativa" : "desativada"}</strong>
						</p>
						{!payload?.sources.length ? (
							<p>Sem sincronizações registradas.</p>
						) : (
							<ul>
								{payload.sources.map((src) => (
									<li key={src.provider}>
										<strong>{src.provider}</strong>: {src.state} ·{" "}
										{src.accepted} novos · {src.duplicates} duplicados
									</li>
								))}
							</ul>
						)}
					</section>

					<section className="nutrition-card">
						<h2>Importar histórico integral do Apple Saúde (export.xml)</h2>
						<p>
							Extraia o <code>export.xml</code> do ZIP exportado pelo iPhone e
							importe séries históricas de FC, FC de repouso, HRV SDNN, passos,
							energia ativa e SpO₂ com deduplicação idempotente.
						</p>
						<div className="controls">
							<label>
								Arquivo export.xml
								<input
									type="file"
									accept=".xml,text/xml"
									disabled={importingXml}
									onChange={(e) => setXmlFile(e.target.files?.[0] ?? null)}
								/>
							</label>
							<label>
								Janela histórica
								<select
									value={xmlRange}
									disabled={importingXml}
									onChange={(e) => {
										const v = e.target.value;
										setXmlRange(
											v === "30" || v === "365" || v === "all" ? v : "90",
										);
									}}
								>
									<option value="30">Últimos 30 dias</option>
									<option value="90">Últimos 90 dias</option>
									<option value="365">Últimos 365 dias</option>
									<option value="all">Histórico completo</option>
								</select>
							</label>
						</div>
						<label className="coach-check">
							<input
								className="warmup"
								type="checkbox"
								checked={onlyWatch}
								disabled={importingXml}
								onChange={(e) => setOnlyWatch(e.target.checked)}
							/>
							Filtrar apenas amostras com origem Apple Watch
						</label>
						<div className="actions">
							<button
								type="button"
								className="primary"
								disabled={!xmlFile || importingXml || !payload?.canSave}
								onClick={() => void runAppleXmlImport()}
							>
								{importingXml ? "Importando XML…" : "Importar métricas do XML"}
							</button>
						</div>
						{xmlProgress && <p role="status">{xmlProgress}</p>}
					</section>
				</section>
			)}

			{tab === "privacy" && (
				<section className="coach-stack">
					<section className="nutrition-card">
						<h2>Exportação dos seus dados</h2>
						<p>
							Baixe uma cópia completa dos seus registros (amostras, sono,
							check-ins, diário, treinos, nutrição, medições e preferências),
							sem incluir segredos ou hashes de tokens.
						</p>
						<div className="actions">
							<a
								href="/api/export?format=json"
								download="health-os-export.json"
							>
								Baixar JSON completo
							</a>
							<a href="/api/export?format=csv" download="health-os-export.csv">
								Baixar CSV de séries
							</a>
						</div>
					</section>

					<section className="nutrition-card">
						<h2>IA e modelos</h2>
						<p>
							Consentimento externo:{" "}
							<strong>
								{payload?.aiConsent.enabled
									? `Ativo (${payload.aiConsent.provider ?? "nenhum"})`
									: "Desativado (zero egress)"}
							</strong>
						</p>
						<div className="actions">
							<a href="/insights?tab=coach">
								Configurar consentimento no AI Coach →
							</a>
							<a href="/lab">Abrir Algorithm Lab →</a>
						</div>
					</section>

					<section className="nutrition-card">
						<h2>Tokens de ingestão</h2>
						<p>
							Para rotacionar ou revogar tokens no terminal seguro do Mac, use{" "}
							<code>zsh -f scripts/admin.zsh rotate apple|garmin</code>.
						</p>
						{!payload?.tokens.length ? (
							<p>Nenhum token registrado.</p>
						) : (
							<div className="insights-table">
								<table>
									<thead>
										<tr>
											<th>Escopo</th>
											<th>Criado em</th>
											<th>Expira em</th>
											<th>Status</th>
										</tr>
									</thead>
									<tbody>
										{payload.tokens.map((t) => (
											<tr key={t.id}>
												<td>{t.scope}</td>
												<td>{t.createdAt.slice(0, 10)}</td>
												<td>{t.expiresAt.slice(0, 10)}</td>
												<td>{t.revokedAt ? "Revogado" : "Ativo"}</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						)}
					</section>
				</section>
			)}
		</>
	);
}
