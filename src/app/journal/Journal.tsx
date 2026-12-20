"use client";
import { useEffect, useState } from "react";
import { shift } from "@/engines/contracts";
import { answers, displayAnswer } from "@/engines/journal";
import { muscles } from "@/engines/training";
import {
	type Change,
	type Check,
	catalog,
	change,
	clockTime,
	type Habit,
	type JournalData,
	periods,
	ratings,
	validAnswer,
} from "@/validation/journal";
import { date, Icon } from "../dashboard/ui";
import { AnswerForm, CheckinForm, HabitForm } from "./Forms";
import { Impact } from "./Impact";

const empty: JournalData = {
	entries: [],
	outcomes: {},
	links: [],
	canSave: false,
};
type Editor = {
	kind: "definition" | "checkin" | "event";
	habit?: Habit;
	entry?: Change;
	period?: Check["period"];
	id: string;
	time: string;
};
function detail({ body }: Change, habits: Habit[]) {
	if (body.kind === "checkin")
		return [
			periods[body.period],
			...Object.entries(ratings).map(([k, v]) =>
				body[k as keyof typeof ratings] === undefined
					? ""
					: `${v} ${body[k as keyof typeof ratings]}`,
			),
			...(body.muscles ?? []).map((m) =>
				[
					muscles[m.muscle],
					m.soreness !== undefined ? `dor ${m.soreness}` : "",
					m.fatigue !== undefined ? `fadiga ${m.fatigue}` : "",
				]
					.filter(Boolean)
					.join(" "),
			),
			body.note,
		]
			.filter(Boolean)
			.join(" · ");
	if (body.kind === "event") {
		const habit = habits.find((h) => h.id === body.habit);
		return [habit?.name, habit && displayAnswer(habit, body.value), body.note]
			.filter(Boolean)
			.join(" · ");
	}
	return "";
}
export function Journal({
	initial,
	today,
	zone,
}: {
	initial: string;
	today: string;
	zone: string;
}) {
	const [day, setDay] = useState(initial),
		[windowEnd, setEnd] = useState({ end: initial });
	const [data, setData] = useState<JournalData>(),
		[updates, setUpdates] = useState<Change[]>([]);
	const [editor, setEditor] = useState<Editor>(),
		[query, setQuery] = useState(""),
		[showAll, setShowAll] = useState(false),
		[selected, setSelected] = useState("");
	const [busy, setBusy] = useState(false),
		[status, setStatus] = useState(""),
		[failed, setFailed] = useState(false);
	useEffect(() => {
		const controller = new AbortController();
		setFailed(false);
		fetch(
			`/api/journal?from=${shift(windowEnd.end, -89)}&to=${windowEnd.end}`,
			{
				cache: "no-store",
				signal: controller.signal,
			},
		)
			.then(async (response) => {
				if (response.status === 401) {
					window.location.assign("/");
					return;
				}
				if (!response.ok) throw Error();
				const result: JournalData = await response.json();
				if (!controller.signal.aborted) setData(result);
			})
			.catch(() => {
				if (!controller.signal.aborted) setFailed(true);
			});
		return () => controller.abort();
	}, [windowEnd]);
	useEffect(() => {
		if (!data) return;
		const key = location.hash.slice(1);
		if (key === "pos-treino") {
			setEditor({
				kind: "checkin",
				period: "post",
				id: crypto.randomUUID(),
				time: clockTime(new Date(), zone),
			});
			window.history.replaceState(null, "", "#checkin");
		}
		if (["impact", "checkin", "habitos", "pos-treino"].includes(key))
			document
				.getElementById(key === "pos-treino" ? "checkin" : key)
				?.scrollIntoView();
	}, [data, zone]);
	const entries = [
		...(data ?? empty).entries.filter(
			(e) => !updates.some((u) => u.id === e.id),
		),
		...updates.filter((u) => !u.deleted),
	];
	const habits = catalog(entries),
		habit = habits.find((h) => h.id === selected) ?? habits[0];
	const linked = data?.links ?? [];
	const all = entries.filter((e) => e.body.kind !== "definition");
	const timeline = [
		...all
			.filter((e) => e.day === day)
			.map((e) => ({
				key: e.id,
				time: e.time,
				label: detail(e, habits),
				entry: e,
				source: e.body.kind === "checkin" ? "Check-in" : "Hábito",
				href: "",
			})),
		...linked
			.filter((l) => l.day === day)
			.map((l, i) => ({ ...l, key: `link${i}`, entry: undefined })),
	].sort((a, b) => (a.time ?? "99").localeCompare(b.time ?? "99"));
	const observed = new Set(
		[
			...all,
			...linked.filter((l) => l.source === "Hoje" || l.source === "Insights"),
		].map((item) => item.day),
	);
	const localTime = () => clockTime(new Date(), zone);
	function go(value: string) {
		if (busy || !value || value > today || value < "1900-01-01") return;
		if (value !== windowEnd.end) setEnd({ end: value });
		setDay(value);
		setEditor(undefined);
		setStatus("");
		window.history.replaceState(null, "", `/journal?day=${value}`);
		window.scrollTo(0, 0);
	}
	function open(
		kind: Editor["kind"],
		h?: Habit,
		entry?: Change,
		period?: Check["period"],
	) {
		setEditor({
			kind,
			habit: h,
			entry,
			period,
			id:
				entry?.id ??
				(kind === "definition" ? h?.id : undefined) ??
				crypto.randomUUID(),
			time: entry?.time ?? localTime(),
		});
		setStatus("");
		requestAnimationFrame(() =>
			document.getElementById("checkin")?.scrollIntoView({ block: "start" }),
		);
	}
	function cancel() {
		setEditor(undefined);
		setStatus("");
	}
	async function submit(draft: Change) {
		if (!data || busy) return;
		const parsed = change.safeParse(draft);
		if (!parsed.success) {
			setStatus(
				"Revise os campos. Inclua ao menos uma resposta e atribua uma nota a cada região selecionada.",
			);
			return;
		}
		if (draft.day === today && draft.time > localTime()) {
			setStatus("Escolha um horário que já passou.");
			return;
		}
		if (draft.body.kind === "event") {
			const body = draft.body,
				h = habits.find((i) => i.id === body.habit);
			if (!h || !validAnswer(h, body.value)) {
				setStatus("Confira o valor informado.");
				return;
			}
		}
		setBusy(true);
		try {
			let saved: Change = { ...parsed.data, revision: draft.revision + 1 };
			if (data.canSave) {
				const response = await fetch("/api/journal", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(parsed.data),
				});
				if (!response.ok) {
					setStatus(
						response.status === 409
							? "Esse registro mudou em outra aba. Recarregue o diário."
							: response.status === 400
								? "Confira os campos e preserve as opções existentes."
								: "Falha ao salvar. Tente novamente.",
					);
					return;
				}
				saved = (await response.json()).entry;
			}
			setUpdates((current) => [
				...current.filter((e) => e.id !== saved.id),
				saved,
			]);
			if (saved.body.kind === "event") setSelected(saved.body.habit);
			if (saved.body.kind === "definition") setSelected(saved.id);
			setEditor(undefined);
			setStatus(
				`${
					saved.deleted
						? "Registro removido"
						: data.canSave
							? "Salvo"
							: "Guardado nesta aba"
				}.`,
			);
		} catch {
			setStatus("Sem confirmação do servidor. Tente novamente.");
		} finally {
			setBusy(false);
		}
	}
	function save(body: Change["body"], time?: string) {
		if (editor)
			void submit({
				id: editor.id,
				day: body.kind === "definition" ? today : day,
				time: time ?? localTime(),
				revision:
					editor.entry?.revision ??
					(body.kind === "definition" ? editor.habit?.revision : 0) ??
					0,
				body,
			});
	}
	const dailyChecks = entries.filter(
		(e) => e.day === day && e.body.kind === "checkin",
	);
	const tracked = habits.filter((h) => !h.paused && h.favorite);
	const answered = tracked.filter((h) =>
		answers(entries, h.id).some((e) => e.day === day),
	);
	const shown = habits.filter((h) =>
		query
			? [h.group, h.name].join(" ").toLowerCase().includes(query.toLowerCase())
			: showAll || (!h.paused && h.favorite),
	);
	return (
		<main className="journal">
			<header>
				<a href="/">
					<Icon name="left" size={16} /> Health OS
				</a>
				<a href="/insights">
					Insights <Icon name="arrow" size={16} />
				</a>
			</header>
			<div className="jRow">
				<div>
					<h1>Diário</h1>
					<p>{date(day)}</p>
				</div>
				<input
					type="date"
					aria-label="Data do diário"
					value={day}
					min="1900-04-01"
					max={today}
					onChange={(e) => {
						if (e.target.validity.valid) go(e.target.value);
					}}
				/>
			</div>
			<div className="jWeek">
				{Array.from({ length: 7 }, (_, i) => shift(day, i - 6)).map((d) => (
					<button
						type="button"
						key={d}
						aria-label={date(d) + (observed.has(d) ? ", preenchido" : "")}
						aria-pressed={d === day}
						data-filled={observed.has(d)}
						onClick={() => go(d)}
					>
						{date(d, { weekday: "short" }).slice(0, 3)}
						<b>{Number(d.slice(-2))}</b>
					</button>
				))}
			</div>
			<div className="jRow">
				<small>● Com registros</small>
				<div>
					<button type="button" onClick={() => go(today)}>
						Hoje
					</button>{" "}
					<a href="#impact">Ver impacto ↓</a>
				</div>
			</div>
			{failed ? (
				<p role="alert">
					Não foi possível carregar o diário.{" "}
					<button type="button" onClick={() => setEnd({ end: day })}>
						Tentar de novo
					</button>
				</p>
			) : !data ? (
				<p role="status">Carregando diário…</p>
			) : (
				<>
					{!data.canSave && (
						<p className="jWarning">
							Modo temporário · As alterações ficam nesta aba até sair ou
							recarregar.
						</p>
					)}
					<fieldset disabled={busy} className="jColumns">
						<div>
							<section className="jPanel jHero" id="checkin">
								<div className="jRow">
									<h2>
										{editor
											? editor.kind === "definition"
												? editor.habit
													? "Editar hábito"
													: "Novo hábito"
												: editor.kind === "event"
													? editor.habit?.name
													: "Check-in"
											: "Como você está?"}
									</h2>
									<Icon name="pulse" />
								</div>
								{editor ? (
									<div key={editor.id}>
										{editor.kind === "checkin" ? (
											<CheckinForm
												save={save}
												time={editor.time}
												initial={
													editor.entry?.body.kind === "checkin"
														? editor.entry.body
														: {
																kind: "checkin",
																period: editor.period ?? "day",
															}
												}
												cancel={cancel}
											/>
										) : editor.kind === "definition" ? (
											<HabitForm
												habit={editor.habit}
												save={save}
												cancel={cancel}
											/>
										) : (
											editor.habit && (
												<AnswerForm
													save={save}
													habit={editor.habit}
													time={editor.time}
													initial={
														editor.entry?.body.kind === "event"
															? editor.entry.body
															: undefined
													}
													cancel={cancel}
												/>
											)
										)}
									</div>
								) : (
									<>
										<p>
											{dailyChecks.length
												? dailyChecks.length === 1
													? "1 check-in neste dia"
													: `${dailyChecks.length} check-ins neste dia`
												: "Escolha um momento para registrar."}
										</p>
										<div className="jPeriods">
											{Object.entries(periods).map(([k, v]) => (
												<button
													key={k}
													data-recorded={dailyChecks.some(
														(e) =>
															e.body.kind === "checkin" && e.body.period === k,
													)}
													type="button"
													onClick={() =>
														open(
															"checkin",
															undefined,
															undefined,
															k as Check["period"],
														)
													}
												>
													<Icon
														size={19}
														name={
															k === "morning"
																? "sun"
																: k === "evening"
																	? "sleep"
																	: k === "post"
																		? "lift"
																		: "pulse"
														}
													/>
													{v}
												</button>
											))}
										</div>
									</>
								)}
							</section>
							<section className="jPanel" id="habitos">
								<div className="jRow">
									<h2>Meus hábitos</h2>
									<button
										className="jSave"
										type="button"
										onClick={() => open("definition")}
									>
										+ Novo hábito
									</button>
								</div>
								{!!tracked.length && (
									<div className="habitProgress">
										<progress
											max={tracked.length}
											value={answered.length}
											aria-label="Favoritos respondidos"
										/>
										<small>
											{answered.length} de {tracked.length} favoritos
											respondidos
										</small>
									</div>
								)}
								<div className="jSearch">
									<input
										type="search"
										placeholder="Buscar no catálogo"
										aria-label="Buscar no catálogo"
										value={query}
										onChange={(e) => setQuery(e.target.value)}
									/>
									<button
										type="button"
										aria-pressed={showAll}
										onClick={() => {
											setShowAll(!showAll);
											setQuery("");
										}}
									>
										{showAll ? "Favoritos" : "Ver todos"}
									</button>
								</div>
								{!shown.length && <p>Nenhum hábito nesta seleção.</p>}
								{shown.map((h) => {
									const rows = answers(entries, h.id).filter(
										(e) => e.day === day,
									);
									const latest = rows[0];
									return (
										<div className="jHabit" data-logged={!!latest} key={h.id}>
											<div>
												<b>
													{h.favorite ? "★ " : ""}
													{h.name}
												</b>
												<small>
													{h.paused
														? "Em pausa"
														: latest
															? `${displayAnswer(h, latest.value)} · ${latest.time}${rows.length > 1 ? ` · ${rows.length} registros` : ""}`
															: h.group}
													{h.goal && ` · ${h.goal}`}
													{h.frequency === "daily"
														? " · todo dia"
														: h.frequency === "weekly"
															? " · semanal"
															: ""}
													{h.reminder && ` · lembrar às ${h.reminder}`}
												</small>
											</div>
											<div>
												{!h.paused &&
													h.type === "boolean" &&
													!latest &&
													["Sim", "Não"].map((v) => (
														<button
															type="button"
															key={v}
															onClick={() =>
																void submit({
																	day,
																	id: crypto.randomUUID(),
																	time: localTime(),
																	revision: 0,
																	body: {
																		kind: "event",
																		habit: h.id,
																		value: v === "Sim",
																	},
																})
															}
														>
															{v}
														</button>
													))}
												{!h.paused && (
													<button
														type="button"
														aria-label={`Registrar ${h.name}`}
														onClick={() => open("event", h)}
													>
														＋
													</button>
												)}
												<button
													type="button"
													aria-label={`Editar ${h.name}`}
													onClick={() => open("definition", h)}
												>
													•••
												</button>
											</div>
										</div>
									);
								})}
								<p>
									Água, creatina e refeições vêm da{" "}
									<a href="/nutricao">Nutrição ↗</a>
								</p>
							</section>
						</div>
						<div>
							<section className="jPanel">
								<h2>Linha do tempo</h2>
								<a href="/insights?tab=diary">Escrever nota do dia →</a>
								{!timeline.length && <p>Ainda sem registros neste dia.</p>}
								{timeline.map((item) => (
									<div key={item.key} className="jMoment">
										<small>{item.time ?? "Sem hora"}</small>
										<div>
											<small>
												{item.href ? (
													<a href={item.href}>{item.source} ↗</a>
												) : (
													item.source
												)}
											</small>
											<div>{item.label}</div>
											{item.entry && (
												<>
													<button
														type="button"
														onClick={() => {
															const e = item.entry;
															if (!e) return;
															const body = e.body;
															open(
																body.kind,
																body.kind === "event"
																	? habits.find((h) => h.id === body.habit)
																	: undefined,
																e,
															);
														}}
													>
														Editar
													</button>{" "}
													<button
														type="button"
														onClick={() => {
															if (
																item.entry &&
																window.confirm(
																	"Remover este registro do diário?",
																)
															)
																void submit({ ...item.entry, deleted: true });
														}}
													>
														Remover
													</button>
												</>
											)}
										</div>
									</div>
								))}
							</section>
							<section className="jPanel" id="impact">
								<label>
									Hábito para analisar
									<select
										value={habit?.id}
										onChange={(e) => setSelected(e.target.value)}
									>
										{habits.map((h) => (
											<option key={h.id} value={h.id}>
												{h.name}
											</option>
										))}
									</select>
								</label>
								{habit && (
									<Impact
										key={habit.id + day}
										habit={habit}
										data={{ ...data, entries }}
										day={day}
										go={go}
									/>
								)}
							</section>
						</div>
					</fieldset>
				</>
			)}
			{(busy || status) && (
				<div role="status" className="jToast">
					{busy ? "Salvando…" : status}
					<button
						type="button"
						onClick={() => setStatus("")}
						aria-label="Fechar mensagem"
					>
						×
					</button>
				</div>
			)}
		</main>
	);
}
