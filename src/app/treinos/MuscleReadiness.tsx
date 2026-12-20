import { useEffect, useState } from "react";
import { dayEnd, localDay } from "@/engines/contracts";
import {
	day,
	defaultMuscle,
	distribution,
	hour,
	muscleRows,
	type Region,
	readiness,
} from "@/engines/muscle";
import { clockTime } from "@/validation/journal";
import type { Command, TrainingExtras } from "@/validation/training";
import type { Workout } from "@/validation/workouts";
import { Anatomy, shadeTone } from "./Anatomy";

const fmt = (n: number) =>
	n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const pct = (n: number | null) =>
	n === null ? "—" : n >= 99.5 ? "≈100%" : `${Math.round(n)}%`;
type Row = ReturnType<typeof muscleRows>[number];
function RecoveryCurve({
	row,
	at,
	model,
}: {
	row: Row;
	at: number;
	model: "linear" | "exponential";
}) {
	const values = Array.from(
		{ length: 61 },
		(_, i) =>
			readiness(row.events, at + (i - 36) * 2 * hour, row.config)[model],
	);
	return (
		<>
			<svg
				viewBox="0 0 300 93"
				role="img"
				aria-label="Prontidão nas últimas 72 horas e projeção de 48 horas sem novas séries"
			>
				<title>Prontidão de 0 a 100%</title>
				{[4, 44, 84].map((y) => (
					<path key={y} stroke="var(--line)" d={`M0 ${y}h300`} />
				))}
				<path stroke="var(--muted)" strokeDasharray="3 3" d="M180 0V88" />
				{values.map((n, i) => {
					const last = values[i - 1];
					if (n === null || last == null) return null;
					const x = i * 5;
					return (
						<path
							key={x}
							d={`M${x - 5} ${84 - last * 0.8}L${x} ${84 - n * 0.8}`}
							fill="none"
							stroke="var(--accent)"
							opacity={i > 36 ? 0.55 : 1}
							strokeWidth={2}
						/>
					);
				})}
			</svg>
			<p className="muscle-title">
				<span>−72 h</span>
				<span>Consulta</span>
				<span>+48 h · {pct(values.at(-1) ?? null)}</span>
			</p>
			<small>Projeção sem novos estímulos · 0 a 100%</small>
		</>
	);
}
export type TrainingProps = {
	records: Workout[];
	extras: TrainingExtras;
	timezone: string;
	busy: boolean;
	change: (commands: Command[]) => Promise<boolean>;
};
export function MuscleReadiness({
	records,
	extras,
	timezone,
	busy,
	change,
}: TrainingProps) {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 30000);
		return () => clearInterval(timer);
	}, []);
	const [date, setDate] = useState("");
	useEffect(() => {
		const d = new URLSearchParams(window.location.search).get("day");
		if (
			d &&
			/^\d{4}-\d{2}-\d{2}$/.test(d) &&
			d >= "1900-01-01" &&
			d <= localDay(new Date(), timezone) &&
			Number.isFinite(Date.parse(d))
		)
			setDate(d);
	}, [timezone]);
	const today = localDay(new Date(now), timezone);
	const at = !date || date >= today ? now : dayEnd(date, timezone);
	const [selected, pick] = useState<Region>();
	const [load, setLoad] = useState(false);
	const [simulation, simulate] = useState("");
	const [status, message] = useState("");
	const [feedback, add] = useState<NonNullable<TrainingExtras["feedback"]>>([]);
	const settings = extras.settings ?? defaultMuscle;
	const selectedTemplate = extras.templates.find(
		(t) => t.key === simulation,
	)?.workout;
	const rows = muscleRows(records, at, settings);
	const ranked = rows
		.filter((r) => r.score !== null)
		.sort((a, b) =>
			load ? b.week.sets - a.week.sets : (a.score ?? 100) - (b.score ?? 100),
		);
	const row = rows.find((r) => r.key === selected) ?? ranked[0] ?? rows[0];
	if (!row) return null;
	const { config, key, week, state, recent, events } = row;
	const upcoming = extras.plans
		?.filter((p) => p.day >= today && !p.cancelled && !p.done && p.template)
		.sort((a, b) => a.day.localeCompare(b.day))
		.find((p) => {
			const w = extras.templates.find((t) => t.key === p.template)?.workout;
			return (
				w?.kind === "strength" &&
				w.sets.some(
					(s) =>
						s.muscle === key || s.secondary === key || s.stabilizer === key,
				)
			);
		});
	const journal = [...(extras.feedback ?? []), ...feedback]
		.filter(
			(e) => Date.parse(e.at) <= at && e.muscles?.some((m) => m.muscle === key),
		)
		.sort((a, b) => b.at.localeCompare(a.at));
	const jiu = records.filter(
		(w) =>
			w.kind === "jiu" &&
			w.regions?.includes(key) &&
			Date.parse(w.startedAt) + w.minutes * 60000 <= at &&
			Date.parse(w.startedAt) + w.minutes * 60000 > at - 42 * day,
	);
	const projection = selectedTemplate
		? muscleRows(
				[
					...records,
					{
						...selectedTemplate,
						id: "simulation",
						startedAt: new Date(
							at - selectedTemplate.minutes * 60000,
						).toISOString(),
					},
				],
				at,
				settings,
			).filter((r) => r.events.some((e) => e.id === "simulation"))
		: [];
	return (
		<section className="ready-map" id="musculos">
			<div className="muscle-title">
				<h2>Prontidão muscular</h2>
				<a href="#fichas">Ver fichas →</a>
			</div>
			<div className="training-toolbar">
				<div className="toggle">
					{["Prontidão", "Carga · 7 dias"].map((name, i) => (
						<button
							key={name}
							type="button"
							aria-pressed={load === !!i}
							onClick={() => setLoad(!!i)}
						>
							{name}
						</button>
					))}
				</div>
				<label>
					Estado em
					<input
						type="date"
						value={date || today}
						min="1900-01-01"
						max={today}
						onChange={(e) => setDate(e.target.value)}
					/>
				</label>
				{date && (
					<button type="button" onClick={() => setDate("")}>
						Agora
					</button>
				)}
			</div>
			<p>
				{load
					? "Séries equivalentes em 7 dias."
					: "Estimativa experimental com base em séries de trabalho."}{" "}
				{date && date < today
					? "Fim do dia com as correções e parâmetros atuais."
					: ""}{" "}
				Selecione uma região para ver os detalhes.
			</p>
			{ranked.length > 0 && (
				<div className="regionFocus">
					{ranked.slice(0, 4).map((r) => (
						<button
							type="button"
							key={r.key}
							aria-pressed={r.key === key}
							onClick={() => pick(r.key)}
						>
							{r.name}
							<strong>{load ? fmt(r.week.sets) : pct(r.score)}</strong>
						</button>
					))}
				</div>
			)}
			<div className="ready-layout">
				<div>
					<Anatomy rows={rows} selected={key} onPick={pick} load={load} />
					<a className="muscleJump" href="#muscle-detail">
						{row.name} · {load ? `${fmt(week.sets)} séries` : pct(row.score)} ↓
					</a>
					<details>
						<summary>Lista de músculos · {rows.length} regiões</summary>
						<div className="muscle-list">
							{rows.map((r) => (
								<button
									type="button"
									aria-pressed={key === r.key}
									key={r.key}
									onClick={() => pick(r.key)}
								>
									{r.name}{" "}
									<b
										className={
											r.score === null
												? "muscle-tone-muted"
												: `muscle-tone-${load ? "load" : "ready"}-${shadeTone(r, load)}`
										}
									>
										{load && r.score !== null ? fmt(r.week.sets) : pct(r.score)}
									</b>
								</button>
							))}
						</div>
					</details>
				</div>
				<article className="muscle-detail" id="muscle-detail">
					<div className="muscle-title">
						<h3>{row.name}</h3>
						<strong>{pct(row.score)}</strong>
					</div>
					<label>
						Região
						<select
							value={key}
							onChange={(e) => pick(e.target.value as Region)}
						>
							{rows.map((r) => (
								<option key={r.key} value={r.key}>
									{r.name} · {pct(r.score)}
								</option>
							))}
						</select>
					</label>
					{upcoming && (!date || date === today) && (
						<a className="plannedRegion" href="#calendario">
							<small>
								{row.name} no calendário ·{" "}
								{upcoming.day === today
									? "Hoje"
									: upcoming.day.slice(5).split("-").reverse().join("/")}
							</small>
							{upcoming.title} →
						</a>
					)}
					{state.last > 0 && (
						<p>
							Último estímulo em{" "}
							{new Date(state.last).toLocaleString("pt-BR", {
								timeZone: timezone,
							})}{" "}
							· há {fmt((at - state.last) / hour)} h
						</p>
					)}
					{row.score === null ? (
						<p>
							Sem séries mapeadas nos últimos 42 dias. Registre os músculos
							envolvidos ao concluir o treino.
						</p>
					) : (
						<>
							<p>{fmt(week.sets)} séries equivalentes nos últimos 7 dias</p>
							<p>
								{[
									...new Set(
										events
											.filter((e) => e.at === state.last)
											.map((e) => e.exercise),
									),
								].join(" · ")}
							</p>
							<RecoveryCurve row={row} at={at} model={settings.model} />
							<small>
								Projeção sem novas séries. A estimativa não determina segurança
								para treinar.
							</small>
							<a className="coachLink" href="/insights?tab=coach&topic=treino">
								Analisar minha carga ↗
							</a>
							<details>
								<summary>Como estimamos</summary>
								<p>
									{fmt(week.direct)} diretas + {fmt(week.indirect)} indiretas
									equivalentes em 7 dias · {fmt(week.volume)} kg × reps
									ponderados
								</p>
								<p>
									Fadiga residual de{" "}
									{fmt(
										settings.model === "linear"
											? state.linearResidual
											: state.residual,
									)}{" "}
									séries ponderadas · modelo{" "}
									{settings.model === "linear" ? "linear" : "exponencial"}
								</p>
								<p>
									Confiança provisória · RIR em {recent.rir}/{recent.count}{" "}
									séries de 42 dias. Sem RIR, fator 1. A estimativa não
									determina segurança para treinar.
								</p>
							</details>
							<details>
								<summary>Distribuição · 6 semanas e exercícios</summary>
								<table>
									<thead>
										<tr>
											<th>Dias</th>
											<th>Séries</th>
											<th>Com RIR¹</th>
											<th>kg × reps</th>
										</tr>
									</thead>
									<tbody>
										{[0, 1, 2, 3, 4, 5].map((i) => {
											const d = distribution(
												events.filter(
													(e) =>
														e.at > at - (i + 1) * 7 * day &&
														e.at <= at - i * 7 * day,
												),
											);
											return (
												<tr key={i}>
													<th>
														{i * 7}–{i * 7 + 7}
													</th>
													<td>{fmt(d.sets)}</td>
													<td>{fmt(d.weighted)}</td>
													<td>{fmt(d.volume)}</td>
												</tr>
											);
										})}
									</tbody>
								</table>
								<p>
									¹ RIR 0, 1, 2, 3 e 4+ usam fatores 1,5 / 1,3 / 1,1 / 1 / 0,7.
									O volume relativo soma frações do melhor volume anterior de
									cada exercício. Em 42 dias,{" "}
									{recent.ratio === null
										? "sem referência"
										: `${fmt(recent.ratio)} volumes de referência`}{" "}
									({recent.refs}/{recent.count} séries).
								</p>
								{[...new Set(events.map((e) => e.id))]
									.slice(0, 50)
									.map((id) => {
										const sets = events.filter((e) => e.id === id),
											first = sets[0];
										if (!first) return null;
										const d = distribution(sets);
										return (
											<div key={id}>
												<b>
													{localDay(new Date(first.at), timezone)} ·{" "}
													{fmt(d.weighted)} séries ponderadas
												</b>
												{sets.map((e, i) => (
													// biome-ignore lint/suspicious/noArrayIndexKey: ordered immutable saved sets
													<p key={i}>
														{e.exercise} · {e.kg} kg × {e.reps} ·{" "}
														{e.direct ? "direta" : "indireta"} × {e.sets}{" "}
														{e.side === "left"
															? "· esquerda"
															: e.side === "right"
																? "· direita"
																: ""}
													</p>
												))}
											</div>
										);
									})}
							</details>
						</>
					)}
					<p>
						Jiu-Jitsu · {jiu.length} sessões com fadiga relatada em 42 dias.
						Relatos ficam separados das séries.
					</p>
					{journal.slice(0, 6).map((e) => {
						const m = e.muscles?.find((v) => v.muscle === key);
						return (
							<p key={e.at + JSON.stringify(m)}>
								{e.day} · Dor {m?.soreness ?? "—"}/10 · Fadiga{" "}
								{m?.fatigue ?? "—"}/10
							</p>
						);
					})}
					{(!date || date === today) && (
						<details>
							<summary>Registrar como está agora</summary>
							<form
								key={key}
								className="controls"
								onSubmit={async (e) => {
									e.preventDefault();
									const form = e.currentTarget,
										fields = new FormData(form);
									const instant = new Date(),
										day = localDay(instant, timezone),
										muscles = [
											{
												muscle: key,
												soreness: Number(fields.get("pain")),
												fatigue: Number(fields.get("fatigue")),
											},
										];
									try {
										const res = await fetch("/api/journal", {
											method: "POST",
											headers: { "Content-Type": "application/json" },
											body: JSON.stringify({
												id: crypto.randomUUID(),
												revision: 0,
												day,
												time: clockTime(instant, timezone),
												body: { kind: "checkin", period: "post", muscles },
											}),
										});
										if (!res.ok) throw Error();
										message("Relato salvo no diário.");
										form.reset();
									} catch {
										message(
											"Sem confirmação do diário. Relato mantido nesta aba.",
										);
									}
									add((list) => [
										...list,
										{ at: instant.toISOString(), day, muscles },
									]);
									setNow(Date.now());
								}}
							>
								<label>
									Dor (0–10)
									<input required type="number" min="0" max="10" name="pain" />
								</label>
								<label>
									Fadiga (0–10)
									<input
										required
										type="number"
										min="0"
										max="10"
										name="fatigue"
									/>
								</label>
								<button type="submit" className="primary">
									Salvar relato
								</button>
							</form>
						</details>
					)}
					<p role="status">{status}</p>
				</article>
			</div>
			<details id="muscle-lab">
				<summary>Comparar modelos e simular uma ficha</summary>
				<h3>Algorithm Lab · {row.name}</h3>
				<p>
					Exponencial {pct(row.score === null ? null : state.exponential)} ·
					Linear em 48 h {pct(row.score === null ? null : state.linear)} · v1.
					Mesmas séries. A referência Q define a escala da fadiga residual.
				</p>
				<details>
					<summary>Modelo principal e parâmetros de {row.name}</summary>
					<form
						key={key}
						className="controls"
						onSubmit={async (e) => {
							e.preventDefault();
							const fields = new FormData(e.currentTarget);
							const success = await change([
								{
									category: "settings",
									key: "muscles-v1",
									value: {
										...settings,
										model:
											fields.get("model") === "linear"
												? "linear"
												: "exponential",
										groups: {
											...settings.groups,
											[key]: {
												name: String(fields.get("label")).trim() || config.name,
												halfLife: Number(fields.get("halfLife")),
												q: Number(fields.get("q")),
											},
										},
									},
								},
							]);
							message(
								success
									? "Parâmetros aplicados."
									: "Não foi possível salvar a configuração.",
							);
						}}
					>
						<label>
							Modelo global
							<select name="model" defaultValue={settings.model}>
								<option value="exponential">Exponencial</option>
								<option value="linear">Linear</option>
							</select>
						</label>
						<label>
							Nome da região
							<input
								name="label"
								maxLength={50}
								required
								defaultValue={config.name}
							/>
						</label>
						<label>
							Meia-vida (h)
							<input
								name="halfLife"
								type="number"
								min="1"
								max="168"
								required
								defaultValue={config.halfLife}
							/>
						</label>
						<label>
							Referência Q
							<input
								name="q"
								type="number"
								min=".1"
								max="200"
								step=".1"
								required
								defaultValue={config.q}
							/>
						</label>
						<button className="primary" type="submit" disabled={busy}>
							Aplicar
						</button>
					</form>
				</details>
				<label>
					Simular treino terminando neste instante
					<select value={simulation} onChange={(e) => simulate(e.target.value)}>
						<option value="">Escolha uma ficha de musculação</option>
						{extras.templates
							.filter((t) => t.workout.kind === "strength")
							.map((t) => (
								<option value={t.key} key={t.key}>
									{t.name}
								</option>
							))}
					</select>
				</label>
				{selectedTemplate && (
					<p>
						Simulação sem registro ·{" "}
						{projection
							.map(
								(r) =>
									r.name +
									" " +
									pct(
										rows.find((current) => current.key === r.key)?.score ??
											null,
									) +
									" → " +
									pct(r.score),
							)
							.join(" · ") || "Ficha sem músculos mapeados."}
					</p>
				)}
			</details>
		</section>
	);
}
