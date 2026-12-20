"use client";
import { useEffect, useState } from "react";
import { shift } from "@/engines/contracts";
import {
	type EnergyReport,
	type EnergySource,
	energyModel,
} from "@/engines/energy";

const names = { health: "Health OS", garmin: "Garmin" };
const states = {
	seed: "Referência inicial",
	sleep: "Sono",
	nap: "Cochilo",
	activity: "Treino",
	routine: "Rotina",
	rest: "Repouso",
	external: "Body Battery",
};
const colors = {
	health: "#76e8c2",
	garmin: "#b8a3ff",
	sleep: "#869bff",
	nap: "#b8a3ff",
	activity: "#ffb27d",
	rest: "#76e8c2",
	routine: "#5d8183",
	seed: "transparent",
	external: "transparent",
};
const shortDay = (d: string) => d.slice(5).split("-").reverse().join("/");
const points = (n: number | null | undefined) =>
	n == null ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const signed = (n: number | null) =>
	n == null ? "—" : (n > 0 ? "+" : "") + points(n);
function clock(data: EnergyReport) {
	const fmt = new Intl.DateTimeFormat("pt-BR", {
		hourCycle: "h23",
		hour: "2-digit",
		minute: "2-digit",
		timeZone: data.timezone,
	});
	return (at: string | number) => fmt.format(new Date(at));
}

function Graph({
	data,
	source,
	compare,
}: {
	data: EnergyReport;
	source: EnergySource;
	compare: boolean;
}) {
	const [cursor, setCursor] = useState<number | null>(null);
	const time = clock(data);
	const start = Date.parse(data.start),
		span = Date.parse(data.end) - start;
	const x = (at: string) => (600 * (Date.parse(at) - start)) / span;
	const y = (n: number) => 10 + 1.7 * (100 - n);
	const other = source === "health" ? "garmin" : "health";
	const sources: EnergySource[] = compare ? [other, source] : [source];
	const all = sources
		.flatMap((s) => data[s].points.map((p) => ({ p, s })))
		.sort((a, b) => Date.parse(a.p.at) - Date.parse(b.p.at));
	const lastSourceIdx = all.findLastIndex((r) => r.s === source);
	const index = cursor ?? Math.max(0, lastSourceIdx);
	const current = all[index];
	const hint = current?.p;
	const near = (xx: number, yy: number) => {
		let best = Infinity,
			choice = 0;
		for (const [i, { p }] of all.entries()) {
			const distance = Math.hypot(xx - x(p.at), yy - y(p.value));
			if (distance < best) {
				choice = i;
				best = distance;
			}
		}
		setCursor(choice);
	};
	if (!all.length)
		return (
			<div className="eb-empty">
				<h2>Sem leituras neste dia</h2>
				<p>
					Sincronize a Garmin ou consulte um dia anterior. A estimativa precisa
					de um nível inicial da Garmin ou da recuperação da manhã.
				</p>
				<a href="/?view=sync">Ver fontes →</a>
			</div>
		);
	return (
		<>
			<div className="eb-plot">
				<div className="eb-scale">
					<span>100</span>
					<span>50</span>
					<span>0</span>
				</div>
				<svg
					role="img"
					aria-label="Energia de 0 a 100 ao longo do dia. Use o controle abaixo para explorar as leituras."
					viewBox="0 0 600 210"
					preserveAspectRatio="none"
					onPointerDown={(e) => {
						const rect = e.currentTarget.getBoundingClientRect();
						near(
							((e.clientX - rect.left) / rect.width) * 600,
							((e.clientY - rect.top) / rect.height) * 210,
						);
					}}
				>
					<title>Curva de energia e intervalos observados</title>
					{[10, 52.5, 95, 137.5, 180].map((v) => (
						<path
							key={v}
							d={`M0 ${v} H600`}
							stroke="#2a4144"
							strokeDasharray="4 6"
						/>
					))}
					{sources.map((s) => {
						const entries = data[s].points;
						return (
							<g
								key={s}
								stroke={colors[s]}
								fill="none"
								opacity={s === source ? 1 : 0.8}
							>
								<path
									vectorEffect="non-scaling-stroke"
									d={entries
										.map((p, i) => {
											const prev = entries[i - 1];
											const anchor =
												p.gap && prev && p.state !== "external"
													? `M${x(p.from)} ${y(prev.value)} `
													: "";
											return (
												anchor +
												(i && (anchor || !p.gap) ? "L" : "M") +
												x(p.at) +
												" " +
												y(p.value)
											);
										})
										.join(" ")}
									strokeLinecap="round"
									strokeLinejoin="round"
									strokeWidth={s === source ? 2.8 : 1.7}
								/>
								{entries.map((p, i) =>
									p.gap || i === entries.length - 1 || entries[i + 1]?.gap ? (
										<circle
											key={p.at}
											cx={x(p.at)}
											cy={y(p.value)}
											r="2.5"
											fill={colors[s]}
										/>
									) : null,
								)}
							</g>
						);
					})}
					{data.health.points.map((p) => (
						<rect
							key={p.at}
							x={x(p.from)}
							y="197"
							width={Math.max(0, x(p.at) - x(p.from))}
							height="7"
							rx="1"
							fill={colors[p.state]}
						/>
					))}
					{current && hint && (
						<g stroke={colors[current.s]}>
							<path d={`M${x(hint.at)} 4 V206`} strokeDasharray="4 3" />
							<circle
								cx={x(hint.at)}
								cy={y(hint.value)}
								r="5"
								strokeWidth="3"
								fill="#102225"
							/>
						</g>
					)}
				</svg>
				<div className="eb-axis">
					{[0, 1, 2, 3, 4].map((i) => (
						<span key={i}>
							{i === 4 ? "24h" : time(start + (i * span) / 4)}
						</span>
					))}
				</div>
			</div>
			<div className="eb-legend">
				{(["sleep", "nap", "activity", "rest", "routine"] as const)
					.filter((state) => data.health.points.some((p) => p.state === state))
					.map((k) => (
						<span key={k}>
							<svg aria-hidden="true" width="9" height="9">
								<rect width="9" height="9" rx="2" fill={colors[k]} />
							</svg>
							{states[k]}
						</span>
					))}
			</div>
			<input
				className="eb-range"
				aria-label="Explorar medições"
				type="range"
				min="0"
				max={all.length - 1}
				value={index}
				onChange={(e) => setCursor(Number(e.target.value))}
			/>
			{current && hint && (
				<div aria-live="polite" className="eb-readout">
					<div>
						<strong>
							{time(hint.at)} · {states[hint.state]}
						</strong>
						<span>{points(hint.value)} pts</span>
					</div>
					<p>
						{names[current.s]} · {hint.source}
						{hint.delta !== null &&
							` · ${signed(hint.delta)} desde ${time(hint.from)}`}
						{hint.bpm !== undefined && ` · ${hint.bpm} bpm`}
						{hint.stress !== undefined && ` · estresse ${hint.stress}/100`}
						{hint.rpe !== undefined && ` · RPE ${hint.rpe}/10`}
						{hint.efficiency !== undefined &&
							` · ${Math.round(hint.efficiency * 100)}% dormindo`}
					</p>
				</div>
			)}
		</>
	);
}
function Journal({ data, reload }: { data: EnergyReport; reload: () => void }) {
	const time = clock(data);
	const [energy, setEnergy] = useState(5);
	const [at, setAt] = useState(time(data.asOf));
	const [status, setStatus] = useState("");
	const [busy, setBusy] = useState(false);
	return (
		<section className="eb-journal">
			<h2>Como está sua energia?</h2>
			<p>
				Registre a sensação do momento no diário. Ela fica separada da
				estimativa.
			</p>
			<form
				onSubmit={async (e) => {
					e.preventDefault();
					setBusy(true);
					setStatus("");
					try {
						const res = await fetch("/api/journal", {
							method: "POST",
							headers: { "Content-Type": "application/json" },
							body: JSON.stringify({
								id: crypto.randomUUID(),
								revision: 0,
								day: data.day,
								time: at,
								body: { kind: "checkin", period: "day", energy },
							}),
						});
						if (!res.ok) throw Error();
						setStatus("Check-in salvo no diário.");
						reload();
					} catch {
						setStatus("Confira o horário e tente salvar novamente.");
					} finally {
						setBusy(false);
					}
				}}
			>
				<label>
					Energia percebida <strong>{energy}/10</strong>
					<input
						className="eb-range"
						type="range"
						min={0}
						max={10}
						value={energy}
						onChange={(e) => setEnergy(Number(e.target.value))}
					/>
				</label>
				<div>
					<input
						aria-label="Horário do check-in"
						type="time"
						required
						value={at}
						onChange={(e) => setAt(e.target.value)}
					/>
					<button disabled={busy || !data.writable} type="submit">
						{busy ? "Salvando…" : "Registrar"}
					</button>
				</div>
			</form>
			<p role="status">{status}</p>
			{data.checkins.length > 0 && (
				<div className="eb-checks">
					{data.checkins.map((r) => (
						<span key={r.id ?? r.at}>
							{time(r.at)} · <b>{r.value}/10</b>
						</span>
					))}
				</div>
			)}
			<a href={`/journal?day=${data.day}`}>Ver diário →</a>
		</section>
	);
}

function History({
	data,
	days,
	setDays,
	source,
	compare,
}: {
	data: EnergyReport;
	days: number;
	setDays: (n: number) => void;
	source: EnergySource;
	compare: boolean;
}) {
	const from = shift(data.day, 1 - days);
	const valid = data.history.filter((d) => d[source] !== null);
	const mean = valid.length
		? valid.reduce((a, b) => a + (b[source] ?? 0), 0) / valid.length
		: null;
	const columns: EnergySource[] = compare ? ["health", "garmin"] : [source];
	return (
		<section className="eb-history">
			<div className="eb-row">
				<h2>Histórico</h2>
				<div className="eb-toggle">
					{[7, 30, 90].map((n) => (
						<button
							type="button"
							aria-pressed={days === n}
							key={n}
							onClick={() => setDays(n)}
						>
							{n} dias
						</button>
					))}
				</div>
			</div>
			<p>
				{names[source]} · Último nível do dia · Média {points(mean)} ·{" "}
				{valid.length}/{data.history.length} dias com dados
			</p>
			<div className="eb-strip">
				{data.history.map((d) => (
					<a
						href={`/energia?day=${d.day}`}
						key={d.day}
						aria-label={
							shortDay(d.day) +
							" · " +
							columns.map((c) => `${names[c]} ${points(d[c])}`).join(" · ")
						}
						title={
							shortDay(d.day) +
							" · " +
							columns.map((c) => `${names[c]} ${points(d[c])}`).join(" · ")
						}
					>
						<svg
							aria-hidden="true"
							viewBox="0 0 20 104"
							preserveAspectRatio="none"
						>
							{columns.map((s, i) => {
								const value = d[s];
								return (
									<rect
										key={s}
										x={i ? 10 : 0}
										width={compare ? 9 : 18}
										y={value === null ? 101 : 100 - value}
										height={value === null ? 3 : value + 3}
										rx="1"
										fill={value === null ? "#425557" : colors[s]}
									/>
								);
							})}
						</svg>
						{days === 7 && <span>{shortDay(d.day)}</span>}
					</a>
				))}
			</div>
			{days !== 7 && (
				<div className="eb-axis">
					<span>{shortDay(from)}</span>
					<span>{shortDay(data.day)}</span>
				</div>
			)}
			<details>
				<summary>Ver valores por dia</summary>
				<div className="eb-days">
					{data.history
						.slice()
						.reverse()
						.map((d) => (
							<a key={d.day} href={`/energia?day=${d.day}`}>
								<strong>{shortDay(d.day)}</strong>
								{columns.map((c) => (
									<span key={c}>
										{names[c]} {points(d[c])}
									</span>
								))}
							</a>
						))}
				</div>
			</details>
		</section>
	);
}

function Detail({
	data,
	days,
	setDays,
	reload,
}: {
	data: EnergyReport;
	days: number;
	setDays: (n: number) => void;
	reload: () => void;
}) {
	const [choice, setChoice] = useState<EnergySource | null>(null);
	const [compare, setCompare] = useState(false);
	const [feedback, setFeedback] = useState("");
	const [busy, setBusy] = useState(false);
	const source = choice ?? data.primary;
	const curve = data[source],
		time = clock(data),
		latest = curve.points.at(-1),
		first = curve.points[0];
	const both = data.health.current !== null && data.garmin.current !== null;
	const stale =
		latest &&
		Math.min(Date.parse(data.end), Date.parse(data.asOf)) -
			Date.parse(latest.at) >
			60 * 60 * 1000;
	const impact = curve.points
		.filter((p) => p.delta !== null)
		.sort((a, b) => (b.delta ?? 0) - (a.delta ?? 0));
	const extremes = [impact[0], impact.at(-1)].filter(
		(p, i) => p?.delta && (i === 0 ? p.delta > 0 : p.delta < 0),
	);
	return (
		<>
			<div className="eb-grid">
				<section className="eb-main">
					<div className="eb-row">
						<div className="eb-toggle">
							{(["health", "garmin"] as const).map((s) => (
								<button
									type="button"
									key={s}
									aria-pressed={source === s}
									onClick={() => {
										setChoice(s);
										setFeedback("");
									}}
								>
									<span data-source={s}>●</span> {names[s]}
								</button>
							))}
						</div>
						{both && (
							<label>
								<input
									type="checkbox"
									checked={compare}
									onChange={(e) => setCompare(e.target.checked)}
								/>{" "}
								Comparar
							</label>
						)}
					</div>
					<div className="eb-title">
						<div>
							<small>
								{source === "health"
									? "Health OS Energy Battery · estimativa"
									: "Garmin Body Battery · importado"}
							</small>
							<div className="eb-score" data-source={source}>
								{points(curve.current)}
								<small> / 100</small>
							</div>
						</div>
						<div className="eb-totals">
							<small>Recarga</small>
							<strong>
								{curve.charged === null ? "—" : `+${points(curve.charged)}`}
							</strong>
							<small>Drenagem</small>
							<strong>
								{curve.drained === null ? "—" : `−${points(curve.drained)}`}
							</strong>
						</div>
					</div>
					{latest && first && (
						<p>
							Última leitura às {time(latest.at)}
							{first !== latest &&
								" · " +
									signed(latest.value - first.value) +
									" pts desde " +
									time(first.at)}{" "}
						</p>
					)}
					{latest && (stale || curve.coverage < 0.6) && (
						<p className="eb-warn">
							Cobertura parcial. A linha para onde faltam registros.
						</p>
					)}
					<Graph
						data={data}
						source={source}
						compare={both && compare}
						key={source + String(compare) + data.asOf}
					/>
					<div className="eb-row eb-source">
						{source === data.preference ? (
							<small>Fonte principal no painel</small>
						) : (
							<button
								type="button"
								disabled={busy || !data.writable}
								onClick={async () => {
									setBusy(true);
									try {
										const response = await fetch("/api/energy", {
											method: "POST",
											headers: { "Content-Type": "application/json" },
											body: JSON.stringify({ source }),
										});
										if (!response.ok) throw Error();
										setFeedback("Preferência salva.");
										reload();
									} catch {
										setFeedback("Não foi possível salvar a preferência.");
									} finally {
										setBusy(false);
									}
								}}
							>
								Usar {names[source]} no painel
							</button>
						)}
						<a href="/insights?tab=coach&topic=energia">
							Entender minha energia →
						</a>
					</div>
					<p role="status">{feedback}</p>
					{data.primary !== data.preference && (
						<p>
							Sem nível de {names[data.preference]} neste dia. O painel usa{" "}
							{names[data.primary]}.
						</p>
					)}
					{data.seed && (
						<p>
							{data.seed === "garmin"
								? "O Health OS começa na primeira leitura da Garmin. A comparação compartilha esse ponto de partida."
								: "Estimativa iniciada com a recuperação fisiológica da manhã."}
						</p>
					)}
				</section>
				<aside>
					<section className="eb-peaks">
						<h2>Variações do dia</h2>
						{curve.peak && curve.low ? (
							<>
								<div className="eb-row">
									<span>Maior · {time(curve.peak.at)}</span>
									<strong>{points(curve.peak.value)}</strong>
								</div>
								<div className="eb-row">
									<span>Menor · {time(curve.low.at)}</span>
									<strong>{points(curve.low.value)}</strong>
								</div>
								{extremes.map(
									(p) =>
										p && (
											<div className="eb-row" key={p.at}>
												<div>
													{states[p.state]}
													<br />
													<small>
														{time(p.from)} – {time(p.at)}
													</small>
												</div>
												<strong>{signed(p.delta)}</strong>
											</div>
										),
								)}
							</>
						) : (
							<p>Sem valores para comparar.</p>
						)}
					</section>
					<Journal data={data} reload={reload} />
				</aside>
			</div>
			<History
				data={data}
				days={days}
				setDays={setDays}
				source={source}
				compare={compare}
			/>
			<details className="eb-method">
				<summary>Como a energia é estimada</summary>
				<p>
					Modelo {energyModel.version} · {Math.round(curve.coverage * 100)}% de
					cobertura · <a href="/lab">Comparar no Lab →</a>
				</p>
				<p>
					Em janelas de até 15 minutos, uma única condição determina a variação.
					Por hora, o sono e os cochilos somam até 8 pontos proporcionais ao
					tempo dormindo. Repouso com estresse baixo soma até 2. A rotina
					consome de 1,5 a 3 conforme o estresse. O treino consome de 3 a 10 com
					base na FC relativa ou no esforço percebido. Sem medida de intensidade
					vale o mínimo.
				</p>
				<p>
					O nível fica entre 0 e 100. A cobertura indica quanto do tempo
					decorrido tem dados. A Garmin informa os próprios totais. Dias
					passados são reconstruídos com os registros disponíveis, incluindo
					correções.
				</p>
				<p>
					FC máxima configurada · {points(data.maxHr)} bpm. Repouso ·{" "}
					{points(data.resting)} bpm. Fuso · {data.timezone}.
				</p>
			</details>
			<p>
				Indicador de bem-estar. Não fornece diagnóstico ou liberação para
				treinar.
			</p>
		</>
	);
}
export function Energy({ day, today }: { day: string; today: string }) {
	const [days, setDays] = useState(7),
		[attempt, setAttempt] = useState(0);
	const [data, setData] = useState<EnergyReport | null>(null);
	const [error, setError] = useState(false),
		[busy, setBusy] = useState(true);
	const reload = () => setAttempt((n) => n + 1);
	useEffect(() => {
		const abort = new AbortController();
		setBusy(true);
		setError(false);
		fetch(`/api/energy?day=${day}&days=${days}`, {
			cache: attempt ? "reload" : "no-store",
			signal: abort.signal,
		})
			.then(async (r) => {
				if (!r.ok) throw Error();
				return r.json();
			})
			.then((r) => {
				if (!abort.signal.aborted) setData(r);
			})
			.catch(() => {
				if (!abort.signal.aborted) setError(true);
			})
			.finally(() => {
				if (!abort.signal.aborted) setBusy(false);
			});
		return () => abort.abort();
	}, [day, days, attempt]);
	return (
		<main className="eb">
			<div className="eb-wrap">
				<header>
					<a href={`/?day=${day}`}>← Hoje</a>
					<a href={`/?view=sleep&day=${day}`}>Sono e cochilos ↗</a>
				</header>
				<div className="eb-row eb-heading">
					<h1>Energia</h1>
					<nav aria-label="Dia da energia">
						{day > "1900-02-01" && (
							<a
								aria-label="Dia anterior"
								href={`/energia?day=${shift(day, -1)}`}
							>
								‹
							</a>
						)}
						<input
							aria-label="Selecionar data"
							type="date"
							value={day}
							min="1900-02-01"
							max={today}
							onChange={(e) => {
								if (e.target.value && e.target.validity.valid)
									window.location.assign(`/energia?day=${e.target.value}`);
							}}
						/>
						{day < today && (
							<a
								aria-label="Próximo dia"
								href={`/energia?day=${shift(day, 1)}`}
							>
								›
							</a>
						)}
					</nav>
				</div>
				{error && (
					<p role="alert">
						Não foi possível atualizar.{" "}
						<button type="button" onClick={reload}>
							Tentar novamente
						</button>
					</p>
				)}
				{busy && !data && <p role="status">Carregando energia…</p>}
				{data && (
					<Detail
						key={data.day}
						data={data}
						days={days}
						setDays={setDays}
						reload={reload}
					/>
				)}
			</div>
		</main>
	);
}
