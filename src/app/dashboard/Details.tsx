import { useState } from "react";
import type { GarminActivitySummary, GarminDaySummary } from "@/db/records";
import type { Daily, Overview } from "@/engines/overview";
import type { AiResponse } from "@/validation/ai";
import { Ratings } from "./Checkin";
import {
	clock,
	date,
	duration,
	format,
	Icon,
	type Indicator,
	indicators,
	Ring,
	read,
	Trend,
} from "./ui";

type Open = (day: string) => void;
function RecoveryDial({ value }: { value: number | null }) {
	const fraction = Math.min(1, Math.max(0, (value ?? 0) / 100));
	const angle = ((135 + 270 * fraction) * Math.PI) / 180;
	return (
		<span className="recoveryDial">
			<svg viewBox="0 0 200 184" aria-hidden="true">
				<g transform="rotate(135 100 100)" fill="none" stroke="currentColor">
					<circle
						cx="100"
						cy="100"
						r="80"
						strokeWidth="13"
						pathLength="360"
						strokeDasharray="270 360"
						strokeLinecap="round"
						opacity=".12"
					/>
					{fraction > 0 && (
						<circle
							cx="100"
							cy="100"
							r="80"
							strokeWidth="13"
							pathLength="360"
							strokeDasharray={`${fraction * 270} 360`}
							strokeLinecap="round"
						/>
					)}
					<circle
						cx="100"
						cy="100"
						r="95"
						strokeWidth="5"
						pathLength="360"
						strokeDasharray=".85 3.65"
						opacity=".4"
						strokeDashoffset=".425"
					/>
				</g>
				{value !== null && (
					<circle
						cx={100 + 80 * Math.cos(angle)}
						cy={100 + 80 * Math.sin(angle)}
						r="3.4"
						fill="var(--page)"
					/>
				)}
			</svg>
			<span>
				<Icon name="heart" size={20} />
				<b>{format(value)}</b>
				<small>de 100</small>
			</span>
		</span>
	);
}
export function Summary({
	row,
	select,
	days,
}: {
	row: Daily;
	models: Overview["models"];
	select: (key: Indicator) => void;
	days?: Daily[];
}) {
	const prior =
		days
			?.slice(-8, -1)
			.flatMap((d) => (d.recovery.value === null ? [] : [d.recovery.value])) ??
		[];
	const score = row.recovery.value;
	const delta =
		prior.length >= 3 && score !== null
			? Math.round(score - prior.reduce((s, v) => s + v, 0) / prior.length)
			: null;
	const diff =
		delta === null
			? ""
			: delta === 0
				? "Na média"
				: `${delta > 0 ? "+" : ""}${delta} pts`;
	return (
		<section className="metrics dayScores" aria-label="Indicadores do dia">
			<button
				type="button"
				className="tile metric recovery"
				onClick={() => select("recovery")}
			>
				<RecoveryDial value={score} />
				<span className="scoreCopy">
					<span className="metricTitle">
						Recuperação <Icon name="right" size={15} />
					</span>
					<small>
						{score === null
							? "Sem dados suficientes"
							: delta !== null
								? `${diff} · média de ${prior.length} dias`
								: row.garmin?.restingHeartRate != null
									? `Repouso · ${row.garmin.restingHeartRate} bpm`
									: "Estimativa do dia"}
					</small>
					{score !== null && row.recovery.confidence !== "suficiente" && (
						<small>Estimativa provisória</small>
					)}
				</span>
			</button>
			{(["sleep", "strain"] as const).map((key) => {
				const sleep = key === "sleep",
					value = read(row, key),
					max = sleep ? 100 : 21;
				return (
					<button
						type="button"
						key={key}
						className={`tile metric ${key}`}
						onClick={() => select(key)}
					>
						<span className="metricTitle">
							<Icon name={sleep ? "sleep" : "bolt"} size={18} />
							{sleep ? "Sono" : "Esforço"}
							<Icon name="right" size={15} />
						</span>
						<strong>
							{format(value, "", sleep ? 0 : 1)}
							{value !== null && <small>{sleep ? "%" : " / 21"}</small>}
						</strong>
						<svg viewBox="0 0 130 5" aria-hidden="true">
							<rect
								width="130"
								height="5"
								rx="2.5"
								fill="currentColor"
								opacity=".18"
							/>
							<rect
								width={(130 * (value ?? 0)) / max}
								height="5"
								rx="2.5"
								fill="currentColor"
							/>
						</svg>
						<small>
							{sleep
								? row.sleep.minutes === null
									? "Sem registro"
									: duration(row.sleep.minutes) +
										(row.sleep.target
											? ` de ${duration(row.sleep.target)}`
											: "")
								: value === null
									? "Sem carga medida"
									: "Carga cardiovascular"}
						</small>
					</button>
				);
			})}
		</section>
	);
}
export function Week({
	days,
	open,
	focus,
	choose,
}: {
	days: Daily[];
	open: Open;
	focus: Indicator;
	choose: (v: Indicator) => void;
}) {
	return (
		<section className="tile week" id="week">
			<div className="bar">
				<h2>Últimos 7 dias</h2>
				<select
					aria-label="Indicador do gráfico"
					value={focus}
					onChange={(e) => choose(e.target.value as Indicator)}
				>
					{(Object.keys(indicators) as Indicator[]).map((k) => (
						<option key={k} value={k}>
							{indicators[k]}
						</option>
					))}
				</select>
			</div>
			<Trend days={days.slice(-7)} indicator={focus} open={open} />
		</section>
	);
}
export function Night({ row, zone }: { row: Daily; zone: string }) {
	const s = row.sleep;
	const stages = [
		["Leve", s.light],
		["Profundo", s.deep],
		["REM", s.rem],
		["Acordado", s.awake],
	] as const;
	const colors = ["#a49bff", "#7565df", "#6ed7c9", "#f6bb79"];
	const total = stages.reduce((n, [, v]) => n + (v ?? 0), 0);
	const details = [
		["Tempo na cama", duration(s.inBed)],
		["Eficiência", format(s.efficiency, "%")],
		["Cochilos antes da noite", duration(s.nap)],
		["Vigília após adormecer", duration(s.waso)],
		["Dívida em 5 noites", duration(s.debt)],
		["Variação do ponto médio", duration(s.schedule.variability)],
		["Jet lag social", duration(s.schedule.socialJetlag)],
		[
			"Horário de sono",
			s.start && s.wake
				? `${clock(s.start, zone)} – ${clock(s.wake, zone)}`
				: "—",
		],
	];
	return (
		<div className="night">
			<section className="tile sleep nightHead">
				<Ring value={s.score.value} max={100} unit="%" />
				<div>
					<h2>Tempo dormindo</h2>
					<strong>{duration(s.minutes)}</strong>
					<p>
						Meta {duration(s.target)} · {s.score.confidence}
					</p>
					{s.quality !== null && (
						<p>
							Qualidade composta: <strong>{s.quality}/100</strong> (duração,
							eficiência, estágios e regularidade)
						</p>
					)}
					{s.score.reasons.map((reason) => (
						<p key={reason}>{reason}</p>
					))}
				</div>
			</section>
			<section className="tile">
				<h2>Estágios estimados</h2>
				{total > 0 ? (
					<svg viewBox="0 0 100 5" className="stages" aria-hidden="true">
						{stages.map(([name, n], i) => (
							<rect
								key={name}
								x={
									(100 *
										stages.slice(0, i).reduce((a, [, v]) => a + (v ?? 0), 0)) /
									total
								}
								width={(100 * (n ?? 0)) / total}
								height="5"
								fill={colors[i]}
							/>
						))}
					</svg>
				) : (
					<p>Sem estágios registrados.</p>
				)}
				<dl>
					{stages.map(([name, n], i) => (
						<div key={name}>
							<dt>
								<svg aria-hidden="true" width="11" height="11">
									<circle cx="5.5" cy="5.5" r="5" fill={colors[i]} />
								</svg>
								{name}
							</dt>
							<dd>{duration(n)}</dd>
						</div>
					))}
				</dl>
				<p>
					Proporção das durações disponíveis. A ordem das fases não foi medida.
				</p>
			</section>
			<section className="tile">
				<h2>Detalhes da noite</h2>
				<dl>
					{details.map(([name, v]) => (
						<div key={name}>
							<dt>{name}</dt>
							<dd>{v}</dd>
						</div>
					))}
				</dl>
			</section>
		</div>
	);
}
export function History({ days, open }: { days: Daily[]; open: Open }) {
	const [count, setCount] = useState(7);
	return (
		<section className="tile history">
			<div className="bar">
				<h2>Resumo diário</h2>
				<select
					aria-label="Período do histórico"
					value={count}
					onChange={(e) => setCount(Number(e.target.value))}
				>
					{[7, 14, 30].map((n) => (
						<option value={n} key={n}>
							{n} dias
						</option>
					))}
				</select>
			</div>
			<div className="record columns">
				<span>Dia</span>
				<span>Recup.</span>
				<span>Sono</span>
				<span>Strain</span>
				<span>Check-in</span>
			</div>
			{days
				.slice(-count)
				.reverse()
				.map((d) => (
					<button
						className="record"
						type="button"
						key={d.day}
						onClick={() => open(d.day)}
					>
						<span>{date(d.day, { day: "2-digit", month: "2-digit" })}</span>
						<span>{format(d.recovery.value, " pts")}</span>
						<span>{duration(d.sleep.minutes)}</span>
						<span>{format(d.strain, "", 1)}</span>
						<span>{d.checkin ? <Icon name="check" size={17} /> : "—"}</span>
					</button>
				))}
		</section>
	);
}
export function GarminReadings({
	garmin,
	batteryFallback,
}: {
	garmin: GarminDaySummary | null;
	batteryFallback?: Overview["battery"];
}) {
	const charged = garmin?.batteryCharged ?? batteryFallback?.charged ?? null;
	const drained = garmin?.batteryDrained ?? batteryFallback?.drained ?? null;
	const items: [string, string][] = [];
	if (garmin?.restingHeartRate != null)
		items.push(["FC de repouso", format(garmin.restingHeartRate, " bpm")]);
	if (garmin?.hrvAvg != null)
		items.push([
			"HRV Garmin (método não confirmado)",
			format(garmin.hrvAvg, "", 1),
		]);
	if (garmin?.hrvHigh != null)
		items.push(["HRV pico 5 min", format(garmin.hrvHigh, "", 1)]);
	if (garmin?.stressAvg != null)
		items.push(["Estresse médio", format(garmin.stressAvg, "/100")]);
	if (garmin?.spo2Avg != null)
		items.push(["SpO₂ noturna", format(garmin.spo2Avg, "%", 1)]);
	if (garmin?.respirationAvg != null)
		items.push(["Respiração", format(garmin.respirationAvg, " rpm", 1)]);
	if (garmin?.vo2Max != null)
		items.push(["VO₂ máximo", format(garmin.vo2Max, " mL/kg/min", 1)]);
	if (garmin?.steps != null) items.push(["Passos", format(garmin.steps)]);
	if (garmin?.activeCalories != null)
		items.push(["Calorias ativas", format(garmin.activeCalories, " kcal")]);
	if (charged !== null || drained !== null)
		items.push([
			"Body Battery",
			`Carga ${format(charged, " pts")} · Consumo ${format(drained, " pts")}`,
		]);
	if (!items.length) return null;
	return (
		<section className="tile readings">
			<h2>Leituras Garmin</h2>
			<dl>
				{items.map(([label, val]) => (
					<div key={label}>
						<dt>{label}</dt>
						<dd>{val}</dd>
					</div>
				))}
			</dl>
		</section>
	);
}

export function GarminActivities({
	activities,
}: {
	activities: GarminActivitySummary[];
}) {
	if (!activities.length) return null;
	return (
		<section className="tile activities">
			<div className="bar">
				<h2>Atividades Garmin</h2>
				<a className="textBtn" href="/treinos#vinculos">
					Abrir em Treinos <Icon name="arrow" size={16} />
				</a>
			</div>
			<ul className="activityList">
				{activities.map((a) => {
					const parts = [duration(a.durationSec / 60)];
					if (a.avgHr != null)
						parts.push(`FC média ${format(a.avgHr, " bpm")}`);
					if (a.distanceM != null && a.distanceM > 0)
						parts.push(format(a.distanceM / 1000, " km", 2));
					if (a.calories != null && a.calories > 0)
						parts.push(format(a.calories, " kcal"));
					return (
						<li key={a.id}>
							<strong className="activityTitle">{a.name}</strong>
							<span className="activityMeta">{parts.join(" · ")}</span>
						</li>
					);
				})}
			</ul>
		</section>
	);
}

export function RecoveryDetail({
	row,
	models,
	today,
	batteryFallback,
	openCheckin,
	openSources,
}: {
	row: Daily;
	models: Overview["models"];
	today: string;
	batteryFallback: Overview["battery"];
	openCheckin: () => void;
	openSources: () => void;
}) {
	const hasReadings =
		row.garmin?.restingHeartRate != null ||
		row.garmin?.hrvAvg != null ||
		row.garmin?.hrvHigh != null ||
		row.garmin?.stressAvg != null ||
		row.garmin?.spo2Avg != null ||
		row.garmin?.respirationAvg != null ||
		row.garmin?.vo2Max != null ||
		row.garmin?.steps != null ||
		row.garmin?.activeCalories != null ||
		row.garmin?.batteryCharged != null ||
		row.garmin?.batteryDrained != null ||
		batteryFallback?.charged != null ||
		batteryFallback?.drained != null;
	return (
		<div className="detailStack">
			<section className="tile recovery nightHead">
				<Ring value={row.recovery.value} max={100} unit="pts" />
				<div>
					<h2>Recuperação estimada</h2>
					<strong>
						{row.recovery.value === null
							? "Dados insuficientes"
							: `${format(row.recovery.value, " pts")}`}
					</strong>
					<details>
						<summary>Sobre a estimativa</summary>
						<p>
							Modelo {models.recovery} ·{" "}
							{format(row.recovery.coverage * 100, "%")} de cobertura ·{" "}
							{row.recovery.value === null
								? "indisponível"
								: row.recovery.confidence}
						</p>
						{row.recovery.reasons.map((reason) => (
							<p key={reason}>{reason}</p>
						))}
						{row.garmin?.hrvAvg != null && (
							<p>
								Usa HRV noturna da Garmin (método não confirmado no OpenAPI) e
								base experimental.
							</p>
						)}
					</details>
				</div>
			</section>
			{hasReadings ? (
				<GarminReadings
					garmin={row.garmin}
					batteryFallback={row.day === today ? batteryFallback : null}
				/>
			) : (
				<section className="tile">
					<h2>Leituras fisiológicas</h2>
					<p>
						Sem leituras Garmin registradas para esta data. Verifique ou execute
						a sincronização em Fontes.
					</p>
					<button type="button" className="textBtn" onClick={openSources}>
						Ir para Fontes <Icon name="arrow" size={16} />
					</button>
				</section>
			)}
			<section className="tile">
				<h2>Check-in do dia</h2>
				{row.checkin ? (
					<Ratings entry={row.checkin} />
				) : (
					<>
						<p>Sem registro subjetivo para esta data.</p>
						{row.day === today && (
							<button type="button" className="textBtn" onClick={openCheckin}>
								Fazer check-in <Icon name="arrow" size={16} />
							</button>
						)}
					</>
				)}
			</section>
		</div>
	);
}

export function StrainDetail({
	row,
	openSources,
}: {
	row: Daily;
	openSources: () => void;
}) {
	const activities = row.garmin?.activities ?? [];
	return (
		<div className="detailStack">
			<section className="tile strain nightHead">
				<Ring value={row.strain} max={21} unit="/21" />
				<div>
					<h2>Carga cardiovascular</h2>
					<p>Esforço acumulado ao longo do dia, em uma escala de 0 a 21.</p>
					<details>
						<summary>Medidas e cobertura</summary>
						<strong>
							{row.load.value === null
								? "TRIMP indisponível"
								: format(row.load.value, " TRIMP", 1)}
						</strong>
						<p>
							{format(row.load.coverage * 100, "%")} de cobertura ·{" "}
							{row.strain === null ? "indisponível" : row.load.confidence}
						</p>
						{row.load.reasons.map((reason) => (
							<p key={reason}>{reason}</p>
						))}
						{activities.length > 0 && (
							<p>
								{row.sessions.some((s) => s.estimated)
									? "FC média disponível em parte das atividades. Sem distribuição por zona nesses trechos."
									: "A série de FC disponível determina a cobertura."}
							</p>
						)}
					</details>
				</div>
			</section>
			{activities.length ? (
				<GarminActivities activities={activities} />
			) : (
				<section className="tile">
					<h2>Atividades Garmin</h2>
					<p>
						Nenhuma atividade Garmin sincronizada para esta data. O cálculo de
						TRIMP/Strain também exige sessões com série de frequência cardíaca.
					</p>
					<div className="sourceActions">
						<a className="sourceBtn" href="/treinos">
							Abrir Treinos
						</a>
						<button type="button" className="textBtn" onClick={openSources}>
							Sincronizar em Fontes <Icon name="arrow" size={16} />
						</button>
					</div>
				</section>
			)}
		</div>
	);
}

export function Diary({
	row,
	models,
	select,
}: {
	row: Daily;
	models: Overview["models"];
	select: (k: Indicator) => void;
}) {
	return (
		<>
			<Summary row={row} models={models} select={select} />
			<GarminReadings garmin={row.garmin} />
			<GarminActivities activities={row.garmin?.activities ?? []} />
			<section className="tile">
				<h2>Check-in do dia</h2>
				{row.checkin ? (
					<Ratings entry={row.checkin} />
				) : (
					<p>Sem registro para esta data.</p>
				)}
			</section>
		</>
	);
}

export function Sources({
	data,
	reload,
	syncGarmin,
	syncing,
	syncMessage,
}: {
	data: Overview;
	reload: () => void;
	syncGarmin: (days: 2 | 7 | 30) => Promise<void>;
	syncing: boolean;
	syncMessage: string;
}) {
	return (
		<section className="tile sources">
			<div className="bar">
				<h2>Sincronização</h2>
				<button className="textBtn" type="button" onClick={reload}>
					<Icon name="sync" size={17} /> Atualizar
				</button>
			</div>
			{(["garmin", "apple"] as const).map((key) => {
				const source = data.sources.find((s) => s.provider === key);
				const stale =
					source &&
					Date.parse(data.at) - Date.parse(source.updated) > 36 * 3600000;
				return (
					<article key={key}>
						<h3>{key === "garmin" ? "Garmin" : "Apple Saúde"}</h3>
						<p>
							{data.persistence === "demo"
								? "Exemplo sem conexão"
								: !source
									? "Sem sincronizações"
									: source.state === "failed"
										? "Última sincronização falhou"
										: stale
											? "Dados antigos · mais de 36 horas"
											: "Sincronização concluída"}
						</p>
						{source && (
							<p>
								{new Date(source.updated).toLocaleString("pt-BR", {
									timeZone: data.zone,
								})}{" "}
								· {source.accepted} novos · {source.duplicates} duplicados
							</p>
						)}
						{key === "garmin" && data.persistence !== "demo" && (
							<div className="sourceActions">
								<button
									type="button"
									className="sourceBtn"
									disabled={syncing || !data.autoSync}
									onClick={() => void syncGarmin(2)}
								>
									<Icon name="sync" size={16} />
									{syncing ? "Sincronizando…" : "Sincronizar agora"}
								</button>
								<button
									type="button"
									className="textBtn"
									disabled={syncing || !data.autoSync}
									onClick={() => void syncGarmin(7)}
								>
									Importar últimos 7 dias
								</button>
								<button
									type="button"
									className="textBtn"
									disabled={syncing || !data.autoSync}
									onClick={() => void syncGarmin(30)}
								>
									Importar histórico (30 dias)
								</button>
							</div>
						)}
						{key === "garmin" && syncMessage && (
							<p className="syncNote" role="status">
								{syncMessage}
							</p>
						)}
					</article>
				);
			})}
			<p>
				{data.persistence === "demo"
					? "Demonstração local sem chamadas de rede."
					: data.autoSync
						? "Sincronização automática Garmin ativa (07:17, 11:17, 16:17 e 22:17). Atualizar consulta os registros já salvos no Health OS."
						: "Sincronização automática pendente de configuração. Atualizar consulta os registros do Health OS."}
			</p>
			<h3>Instalar no iPhone</h3>
			<p>
				Com o site disponível por HTTPS, abra no Safari e escolha Compartilhar →
				Adicionar à Tela de Início. Os dados privados exigem conexão.
			</p>
		</section>
	);
}

export function BriefingCard({
	briefing,
	busy,
	sample,
	onRefresh,
}: {
	briefing: AiResponse | null;
	busy: boolean;
	sample: boolean;
	onRefresh: () => void;
}) {
	return (
		<section className="tile briefing">
			<div className="bar">
				<div className="briefingHead">
					<h2>Resumo da manhã</h2>
					{briefing && (
						<span className="briefingBadge">
							{sample
								? "Demonstração"
								: briefing.mode === "ai"
									? `IA · ${briefing.provider}`
									: "Local"}
						</span>
					)}
				</div>
				{!sample && (
					<button
						type="button"
						className="textBtn"
						disabled={busy}
						onClick={onRefresh}
					>
						<Icon name="sync" size={16} />
						{busy ? "Atualizando…" : "Atualizar"}
					</button>
				)}
			</div>
			{busy && !briefing ? (
				<p>Preparando resumo do dia…</p>
			) : !briefing ? (
				<p>Briefing indisponível no momento.</p>
			) : (
				<>
					<p className="briefingSummary">{briefing.summary}</p>
					<details>
						<summary>Explorar resumo</summary>
						{(briefing.facts.length > 0 || briefing.hypotheses.length > 0) && (
							<details>
								<summary>Ver dados e hipóteses</summary>
								{briefing.facts.length > 0 && (
									<ul className="briefingList">
										{briefing.facts.slice(0, 4).map((fact) => (
											<li key={`${fact.date}-${fact.source}-${fact.statement}`}>
												<span>{fact.statement}</span>
												<small>
													{fact.source} · {fact.date}
												</small>
											</li>
										))}
									</ul>
								)}
								{briefing.hypotheses.length > 0 && (
									<div className="briefingNotes">
										{briefing.hypotheses.slice(0, 2).map((item) => (
											<p key={`${item.basis}-${item.statement}`}>
												<strong>Hipótese:</strong> {item.statement}{" "}
												<small>({item.basis})</small>
											</p>
										))}
									</div>
								)}
							</details>
						)}
						{briefing.actions.length > 0 && (
							<div className="briefingActions">
								{briefing.actions.slice(0, 3).map((action) => (
									<p key={action}>→ {action}</p>
								))}
							</div>
						)}
					</details>
					<div className="briefingFoot">
						<small>{briefing.disclaimer}</small>
						{!sample && (
							<a className="textBtn" href="/insights?tab=coach">
								Perguntar ao assistente <Icon name="arrow" size={16} />
							</a>
						)}
					</div>
				</>
			)}
		</section>
	);
}
