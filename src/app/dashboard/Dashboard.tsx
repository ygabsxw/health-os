"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { localDay, shift } from "@/engines/contracts";
import type { Overview } from "@/engines/overview";
import type { AiResponse } from "@/validation/ai";
import type { Entry } from "@/validation/checkin";
import { Brand } from "../Brand";
import { SectionNav } from "../SectionNav";
import { Checkin, Ratings } from "./Checkin";
import { Battery, DayFlow } from "./DayFlow";
import {
	BriefingCard,
	Diary,
	GarminActivities,
	History,
	Night,
	RecoveryDetail,
	Sources,
	StrainDetail,
	Summary,
	Week,
} from "./Details";
import { example } from "./example";
import { Factors, Sessions, Signals } from "./Signals";
import { SleepPlanner } from "./SleepPlanner";
import { clock, date, Icon, type Indicator } from "./ui";

const views = {
	today: "Hoje",
	sleep: "Sono",
	check: "Check-in",
	calendar: "Histórico",
	sync: "Fontes",
} as const;
const titles = {
	...views,
	recovery: "Recuperação",
	strain: "Strain",
} as const;

type Page = keyof typeof titles;
function demoBriefing(day: string): AiResponse {
	return {
		mode: "deterministic",
		provider: "local",
		model: "demo-v1",
		day,
		summary:
			"Modo demonstração ativo com série sintética: sono consistente, Strain moderado e check-in pronto para simulação.",
		facts: [
			{
				statement: "Exemplo sintético sem conexão externa ou leitura da conta.",
				source: "Demonstração local",
				date: day,
			},
		],
		hypotheses: [
			{
				statement:
					"Consistência de horário tende a sustentar menor dívida de sono ao longo da semana.",
				basis: "Simulação determinística",
			},
		],
		actions: ["Saia da Demonstração para consultar seu briefing real."],
		toolsUsed: [],
		disclaimer:
			"Dados fictícios para visualização; nenhuma requisição de IA foi feita.",
	};
}
export function Dashboard({ timezone }: { timezone: string }) {
	const [page, setPage] = useState<Page>("today");
	const [data, setData] = useState<Overview | null>(null);
	const [detail, setDetail] = useState(false);
	const [sample, setSample] = useState(false);
	const [busy, setBusy] = useState(true);
	const [warning, setWarning] = useState("");
	const [notice, setNotice] = useState("");
	const [focus, setFocus] = useState<Indicator>("recovery");
	const [light, setLight] = useState(false);
	useEffect(() => {
		try {
			const saved = window.localStorage.getItem("health-os-theme") === "light";
			if (saved) setLight(true);
		} catch {}
	}, []);
	function toggleLight() {
		const next = !light;
		setLight(next);
		document.documentElement.classList.toggle("daylight", next);
		try {
			window.localStorage.setItem("health-os-theme", next ? "light" : "dark");
		} catch {}
	}
	const [memory, setMemory] = useState<Entry | null>(null);
	const [simulation, setSimulation] = useState<Entry | null>(null);
	const [syncing, setSyncing] = useState(false);
	const [syncMessage, setSyncMessage] = useState("");
	const [briefing, setBriefing] = useState<AiResponse | null>(null);
	const [briefingBusy, setBriefingBusy] = useState(false);
	const active = useRef<AbortController | null>(null);
	const briefingActive = useRef<AbortController | null>(null);
	const focusTouched = useRef(false);
	const refresh = useCallback(
		async (end?: string, days = 30, background = false) => {
			active.current?.abort();
			const controller = new AbortController();
			active.current = controller;
			if (!background) setBusy(true);
			setWarning("");
			try {
				const response = await fetch(
					end
						? `/api/dashboard?end=${end}&days=${days}`
						: days === 30
							? "/api/dashboard"
							: `/api/dashboard?days=${days}`,
					{ cache: "no-store", signal: controller.signal },
				);
				if (response.status === 401) {
					window.location.replace("/");
					return;
				}
				if (!response.ok) throw Error();
				const next: Overview = await response.json();
				if (!controller.signal.aborted) {
					setData(next);
					if (!focusTouched.current) {
						const recent = next.days.slice(-7);
						const hasRecovery = recent.some((d) => d.recovery.value !== null);
						const hasSleep = recent.some((d) => d.sleep.score.value !== null);
						const hasStrain = recent.some((d) => d.strain !== null);
						if (hasRecovery) setFocus("recovery");
						else if (hasSleep) setFocus("sleep");
						else if (hasStrain) setFocus("strain");
					}
				}
			} catch {
				if (!controller.signal.aborted) {
					setData(null);
					setWarning(
						"Não foi possível carregar seus dados. Verifique a conexão ou a configuração do banco.",
					);
				}
			} finally {
				if (!controller.signal.aborted) setBusy(false);
			}
		},
		[],
	);
	useEffect(() => {
		const params = new URLSearchParams(location.search);
		const key = params.get("view"),
			day = params.get("day");
		if (key && Object.hasOwn(titles, key)) setPage(key as Page);
		void refresh(
			day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined,
			key === "strain" ? 90 : 30,
		);
		return () => active.current?.abort();
	}, [refresh]);
	const today = data?.today ?? localDay(new Date(), timezone);
	const loadBriefing = useCallback(
		async (force = false) => {
			if (sample) {
				setBriefing(demoBriefing(today));
				setBriefingBusy(false);
				return;
			}
			briefingActive.current?.abort();
			const controller = new AbortController();
			briefingActive.current = controller;
			setBriefingBusy(true);
			try {
				const response = await fetch(
					force ? "/api/ai/briefing?refresh=1" : "/api/ai/briefing",
					{ cache: "no-store", signal: controller.signal },
				);
				if (response.status === 401) {
					window.location.replace("/");
					return;
				}
				if (!response.ok) throw Error();
				const next: AiResponse = await response.json();
				if (!controller.signal.aborted) setBriefing(next);
			} catch {
				if (!controller.signal.aborted) setBriefing(null);
			} finally {
				if (!controller.signal.aborted) setBriefingBusy(false);
			}
		},
		[sample, today],
	);
	useEffect(() => {
		if (sample) return;
		void loadBriefing(false);
		return () => briefingActive.current?.abort();
	}, [loadBriefing, sample]);
	const last = data?.days.at(-1);
	const dateKey = last?.day ?? today;
	const pending = sample ? simulation : memory;
	const rows =
		data?.days.map((d) =>
			pending?.day === d.day ? { ...d, checkin: pending } : d,
		) ?? [];
	const row = rows.at(-1);
	const current = rows.find((d) => d.day === today)?.checkin ?? null;
	useEffect(() => {
		const tick = () => {
			if (
				document.visibilityState === "visible" &&
				localDay(new Date(), timezone) !== today
			)
				window.location.reload();
		};
		const timer = setInterval(tick, 60000);
		document.addEventListener("visibilitychange", tick);
		return () => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", tick);
		};
	}, [today, timezone]);
	function load(end?: string) {
		if (sample) setData(example(today, end ?? today, simulation));
		else void refresh(end);
	}
	function navigate(next: Page, day?: string, inspect = false, push = true) {
		if (busy) return;
		setPage(next);
		setDetail(inspect);
		setNotice("");
		const target = day ?? today;
		if (push && typeof window !== "undefined") {
			const params = new URLSearchParams();
			if (next !== "today") params.set("view", next);
			if (target !== today) params.set("day", target);
			if (inspect) params.set("detail", "1");
			const qs = params.toString();
			window.history.pushState(
				{ page: next, day: target, detail: inspect },
				"",
				qs ? `/?${qs}` : "/",
			);
		}
		if (
			next === "strain" &&
			!sample &&
			(!data || dateKey !== target || data.days.length < 90)
		)
			void refresh(target, 90);
		else if (!data || dateKey !== target) load(target);
		window.scrollTo(0, 0);
	}
	useEffect(() => {
		const onPop = () => {
			const params = new URLSearchParams(window.location.search);
			const rawView = params.get("view");
			const allowed: Page[] = [
				"today",
				"recovery",
				"strain",
				"sleep",
				"calendar",
				"check",
				"sync",
			];
			const nextPage = allowed.includes(rawView as Page)
				? (rawView as Page)
				: "today";
			const day = params.get("day") ?? today;
			const inspect = params.get("detail") === "1";
			setPage(nextPage);
			setDetail(inspect);
			if (!sample) void refresh(day, nextPage === "strain" ? 90 : 30);
		};
		window.addEventListener("popstate", onPop);
		return () => window.removeEventListener("popstate", onPop);
	}, [today, sample, refresh]);
	function toggleDemo() {
		active.current?.abort();
		setBusy(false);
		setSimulation(null);
		setBriefing(null);
		setData(null);
		setSample(!sample);
		setNotice("");
		setWarning("");
		setPage("today");
		setDetail(false);
		if (sample) void refresh();
		else setData(example(today, today, null));
	}
	function view(k: Indicator) {
		navigate(k, dateKey);
	}
	async function syncGarmin(days: 2 | 7 | 30) {
		if (syncing || sample) return;
		setSyncing(true);
		setSyncMessage("");
		const chunks =
			days === 2
				? [{ days: 2, offset: 0 }]
				: days === 7
					? [
							{ days: 4, offset: 0 },
							{ days: 3, offset: 4 },
						]
					: [0, 5, 10, 15, 20, 25].map((offset) => ({ days: 5, offset }));
		let accepted = 0;
		let duplicates = 0;
		let empty = 0;
		let failed = 0;
		let fitSynced = 0;
		let completed = 0;
		try {
			for (const [index, chunk] of chunks.entries()) {
				if (chunks.length > 1)
					setSyncMessage(
						`Sincronizando bloco ${index + 1} de ${chunks.length}…`,
					);
				const response = await fetch("/api/sync/garmin/run", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(chunk),
				});
				const body = (await response.json().catch(() => ({}))) as {
					accepted?: number;
					duplicates?: number;
					empty?: number;
					failed?: number;
					fitSynced?: number;
				};
				if (response.status === 401) {
					window.location.replace("/");
					return;
				}
				if (response.status === 429) {
					setSyncMessage(
						completed > 0
							? `Sincronização parcial (${completed}/${chunks.length} blocos): limite temporário ativo. Aguarde cerca de 1 minuto antes de continuar.`
							: "Intervalo de segurança ou limite temporário ativo. Aguarde cerca de 1 minuto antes de tentar novamente.",
					);
					if (completed > 0) await refresh();
					return;
				}
				if (!response.ok) {
					setSyncMessage(
						completed > 0
							? `Sincronização interrompida após ${completed} bloco(s): ${accepted} novos · ${duplicates} já registrados.`
							: "Não foi possível sincronizar a Garmin agora. Verifique a configuração no servidor.",
					);
					if (completed > 0) await refresh();
					return;
				}
				completed++;
				accepted += body.accepted ?? 0;
				duplicates += body.duplicates ?? 0;
				empty += body.empty ?? 0;
				failed += body.failed ?? 0;
				fitSynced += body.fitSynced ?? 0;
			}
			const parts = [`${accepted} novos`, `${duplicates} já registrados`];
			if (fitSynced) parts.push(`${fitSynced} FITs`);
			if (empty) parts.push(`${empty} sem dados`);
			if (failed) parts.push(`${failed} falhas`);
			setSyncMessage(`Sincronização concluída: ${parts.join(" · ")}.`);
			await refresh();
		} catch {
			setSyncMessage("Erro de conexão ao sincronizar a Garmin.");
		} finally {
			setSyncing(false);
		}
	}
	function done(entry: Entry) {
		if (sample) {
			setSimulation(entry);
			setData(example(today, today, entry));
		} else if (data?.persistence === "enabled") {
			setMemory(null);
			void refresh();
		} else setMemory(entry);
		setPage("today");
		setNotice(
			sample
				? "Check-in simulado."
				: data?.persistence === "enabled"
					? "Check-in salvo."
					: "Check-in aplicado só nesta aba. Recarregar ou sair descarta as respostas.",
		);
		window.scrollTo(0, 0);
	}
	const outdated = data?.sources.some(
		(s) =>
			s.state === "failed" ||
			Date.parse(data.at) - Date.parse(s.updated) > 36 * 3600000,
	);
	const historical =
		page === "today" ||
		page === "sleep" ||
		page === "calendar" ||
		page === "recovery" ||
		page === "strain";
	return (
		<main className={`dashboard ${light ? "daylight" : ""}`}>
			<SectionNav
				active={page === "sleep" ? "/?view=sleep" : "/"}
				day={dateKey}
				onView={(key) => navigate(key, key === "today" ? today : dateKey)}
			/>
			<section className="desk">
				<header className="top">
					<Brand />
					<button
						type="button"
						className="syncLink"
						onClick={() => navigate("sync")}
					>
						<span
							className={
								sample || outdated || !data?.sources.length ? "idle" : "fresh"
							}
						/>
						{sample
							? "Dados sintéticos"
							: outdated
								? "Verificar fontes"
								: !data?.sources.length
									? "Sem sincronizações"
									: `Painel atualizado às ${clock(data.at, timezone)}`}
					</button>
					<div className="tools">
						<button className="demoButton" type="button" onClick={toggleDemo}>
							<Icon name={sample ? "close" : "play"} size={15} />
							{sample ? "Sair da demo" : "Demonstração"}
						</button>
						<button
							type="button"
							aria-label={light ? "Tema escuro" : "Tema claro"}
							onClick={toggleLight}
						>
							<Icon name={light ? "sleep" : "sun"} />
						</button>
					</div>
				</header>
				{sample && (
					<div className="sample" role="status">
						Demonstração · Dados sintéticos e alterações temporárias
					</div>
				)}
				<div className="heading">
					<div>
						<h1>
							{page === "today"
								? dateKey !== today
									? "Resumo do dia"
									: data?.displayName
										? `Olá, ${data.displayName}`
										: "Seu dia"
								: page === "calendar" && detail
									? "Resumo do dia"
									: titles[page]}
						</h1>
						<p>
							{date(historical ? dateKey : today, {
								weekday: "short",
								day: "numeric",
								month: "long",
								year: "numeric",
							})}
						</p>
					</div>
					{historical ? (
						<div className="dates">
							<button
								type="button"
								aria-label="Dia anterior"
								disabled={busy || dateKey <= "1900-02-01"}
								onClick={() => navigate(page, shift(dateKey, -1), detail)}
							>
								<Icon name="left" />
							</button>
							<input
								aria-label="Data de referência"
								type="date"
								min="1900-02-01"
								value={dateKey}
								max={today}
								disabled={busy}
								onChange={(e) => {
									if (e.target.value && e.target.validity.valid)
										navigate(page, e.target.value, detail);
								}}
							/>
							<button
								type="button"
								aria-label="Próximo dia"
								disabled={busy || dateKey >= today}
								onClick={() => navigate(page, shift(dateKey, 1), detail)}
							>
								<Icon name="right" />
							</button>
						</div>
					) : null}
				</div>
				<div className="actionRail">
					{dateKey !== today && (
						<button type="button" onClick={() => navigate("today")}>
							Hoje
						</button>
					)}
					{page !== "check" && dateKey === today && (
						<button
							className="cta"
							type="button"
							onClick={() => navigate("check")}
						>
							<Icon name="check" size={17} />
							{current ? "Editar check-in" : "Fazer check-in"}
						</button>
					)}
					{!sample && (
						<details className="addEntry">
							<summary>
								+ Registrar <Icon name="down" size={15} />
							</summary>
							<div>
								<a href={`/journal?day=${dateKey}`}>
									<Icon name="journal" />
									Hábito
								</a>
								<a href={`/nutricao?day=${dateKey}`}>
									<Icon name="food" />
									Refeição
								</a>
								<a href="/treinos#fichas">
									<Icon name="journal" />
									Ficha
								</a>
								<a href="/treinos#workout-form">
									<Icon name="lift" />
									Treino
								</a>
							</div>
						</details>
					)}
					<button type="button" onClick={() => navigate("calendar", dateKey)}>
						<Icon name="calendar" size={16} />
						Histórico
					</button>
					<button type="button" onClick={() => navigate("sync")}>
						<Icon name="sync" size={16} />
						Fontes
					</button>
				</div>
				{notice && (
					<p className="sample" role="status">
						{notice}
					</p>
				)}
				{warning ? (
					<div className="tile" role="alert">
						<p>{warning}</p>
						<button type="button" className="textBtn" onClick={() => load()}>
							Tentar novamente <Icon name="sync" />
						</button>
					</div>
				) : busy ? (
					<p className="tile" role="status">
						Carregando painel…
					</p>
				) : (
					row &&
					data && (
						<>
							{page === "today" && (
								<>
									<div className="vitals">
										<Summary row={row} models={data.models} select={view} />
										<Battery
											key={dateKey + String(sample)}
											day={dateKey}
											demo={sample}
										/>
									</div>
									<div className="pair">
										<Week
											days={rows}
											focus={focus}
											choose={(next) => {
												focusTouched.current = true;
												setFocus(next);
											}}
											open={(day) => navigate("calendar", day, true)}
										/>
										{dateKey === today ? (
											<section className="tile feeling">
												<div className="bar">
													<h2>Check-in diário</h2>
													<Icon name="check" />
												</div>
												{current ? (
													<Ratings entry={current} />
												) : (
													<>
														<h3>Como você está hoje?</h3>
														<p>
															Registre sua energia, fadiga, estresse e dor
															muscular.
														</p>
													</>
												)}
												<button
													type="button"
													className="textBtn"
													onClick={() => navigate("check")}
												>
													{current ? "Revisar respostas" : "Começar"}{" "}
													<Icon name="arrow" size={17} />
												</button>
											</section>
										) : (
											<section className="tile feeling">
												<h2>Check-in</h2>
												{row.checkin ? (
													<Ratings entry={row.checkin} />
												) : (
													<p>Sem respostas registradas.</p>
												)}
												{!sample && (
													<a
														className="textBtn"
														href={`/journal?day=${dateKey}`}
													>
														Abrir diário ↗
													</a>
												)}
											</section>
										)}
									</div>
									{dateKey === today && (
										<BriefingCard
											briefing={briefing}
											busy={briefingBusy}
											sample={sample}
											onRefresh={() => void loadBriefing(true)}
										/>
									)}
									{!sample && <h2 className="groupTitle">Rotina do dia</h2>}
									{!sample && (
										<DayFlow key={dateKey} day={dateKey} data={data} />
									)}
									<h2 className="groupTitle">Tendências e atividades</h2>
									<Signals
										days={rows}
										open={(day) => navigate("calendar", day, true)}
										initial={sample ? 0 : 3}
										expand={
											sample
												? undefined
												: (n) =>
														void refresh(
															dateKey,
															n > 90 ? 365 : n > 30 ? 180 : 90,
															true,
														)
										}
									/>
									<GarminActivities activities={row.garmin?.activities ?? []} />
									<button
										className="tile sourceLink"
										type="button"
										onClick={() => navigate("sync")}
									>
										<Icon name="sync" />
										<span>Garmin e Apple Saúde</span>
										<small>
											{sample
												? "Dados sintéticos"
												: outdated
													? "Verificar sincronização"
													: data.sources.length
														? "Ver atualizações"
														: "Sem sincronizações"}
										</small>
										<Icon name="right" size={16} />
									</button>
								</>
							)}
							{page === "sleep" && (
								<>
									<Night row={row} zone={data.zone} />
									<SleepPlanner
										key={dateKey}
										data={data}
										reload={() => load(dateKey)}
									/>
									<Signals
										initial={1}
										days={rows}
										open={(day) => navigate("sleep", day)}
										expand={
											sample
												? undefined
												: (n) =>
														void refresh(
															dateKey,
															n > 90 ? 365 : n > 30 ? 180 : 90,
															true,
														)
										}
									/>
								</>
							)}
							{page === "recovery" && (
								<>
									<button
										className="textBtn back"
										type="button"
										onClick={() => navigate("today", today)}
									>
										<Icon name="left" /> Voltar para Hoje
									</button>
									<Factors row={row} data={data} />
									<Signals
										days={rows}
										initial={0}
										open={(day) => navigate("recovery", day)}
									/>
									<RecoveryDetail
										row={row}
										models={data.models}
										today={today}
										batteryFallback={data.battery}
										openCheckin={() => navigate("check")}
										openSources={() => navigate("sync")}
									/>
								</>
							)}
							{page === "strain" && (
								<>
									<button
										className="textBtn back"
										type="button"
										onClick={() => navigate("today", today)}
									>
										<Icon name="left" /> Voltar para Hoje
									</button>
									<Sessions row={row} data={data} />
									<Signals
										days={rows}
										initial={2}
										expand={
											sample
												? undefined
												: (n) =>
														void refresh(
															dateKey,
															n > 90 ? 365 : n > 30 ? 180 : 90,
															true,
														)
										}
										open={(day) => navigate("strain", day)}
									/>
									<StrainDetail
										row={row}
										openSources={() => navigate("sync")}
									/>
								</>
							)}
							{page === "calendar" &&
								(detail ? (
									<>
										<button
											className="textBtn back"
											type="button"
											onClick={() => navigate("calendar", dateKey)}
										>
											<Icon name="left" /> Voltar ao histórico
										</button>
										<Diary row={row} models={data.models} select={view} />
										<Battery
											key={`energy-${dateKey}-${sample}`}
											day={dateKey}
											demo={sample}
										/>
										{!sample && (
											<DayFlow key={dateKey} day={dateKey} data={data} />
										)}
										<Week
											days={rows}
											focus={focus}
											choose={(next) => {
												focusTouched.current = true;
												setFocus(next);
											}}
											open={(day) => navigate("calendar", day, true)}
										/>
									</>
								) : (
									<History
										days={rows}
										open={(day) => navigate("calendar", day, true)}
									/>
								))}
							{page === "check" && (
								<Checkin
									current={current}
									today={today}
									persistence={data.persistence}
									done={done}
								/>
							)}
							{page === "sync" && (
								<Sources
									data={data}
									reload={() => load()}
									syncGarmin={syncGarmin}
									syncing={syncing}
									syncMessage={syncMessage}
								/>
							)}
							<p className="footnote">
								Indicadores experimentais · Traço indica dado indisponível.
							</p>
						</>
					)
				)}
			</section>
		</main>
	);
}
