"use client";
import { useId, useState } from "react";
import { rules } from "@/engines/contracts";
import { median } from "@/engines/daily";
import { loadTrend } from "@/engines/load";
import type { Daily, Overview } from "@/engines/overview";
import { date, format } from "./ui";

const metrics = [
	["Recuperação", "pts", "Health OS", (d: Daily) => d.recovery.value],
	["Sono", "min", "Noite principal", (d: Daily) => d.sleep.minutes],
	["Strain", "/21", "Health OS · sessões", (d: Daily) => d.strain],
	["HRV noturna", "ms", "Garmin", (d: Daily) => d.garmin?.hrvAvg],
	["FC de repouso", "bpm", "Garmin", (d: Daily) => d.garmin?.restingHeartRate],
	["Respiração", "rpm", "Garmin", (d: Daily) => d.garmin?.respirationAvg],
	["SpO₂", "%", "Garmin", (d: Daily) => d.garmin?.spo2Avg],
	["Estresse", "pts", "Garmin", (d: Daily) => d.garmin?.stressAvg],
	[
		"VO₂ máx.",
		"mL/kg/min",
		"Garmin · estimativa",
		(d: Daily) => d.garmin?.vo2Max,
	],
	["Passos", "passos", "Garmin", (d: Daily) => d.garmin?.steps],
	["Energia ativa", "kcal", "Garmin", (d: Daily) => d.garmin?.activeCalories],
	["Última FC", "bpm", "Apple Saúde", (d: Daily) => d.readings?.lastHr],
	["FC média", "bpm", "Apple Saúde", (d: Daily) => d.readings?.heartRate],
	[
		"FC de repouso",
		"bpm",
		"Apple Saúde",
		(d: Daily) => d.readings?.restingHeartRate,
	],
	["HRV · SDNN", "ms", "Apple Saúde", (d: Daily) => d.readings?.hrvSDNN],
	["SpO₂", "%", "Apple Saúde", (d: Daily) => d.readings?.spo2],
	[
		"Energia ativa",
		"kcal",
		"Apple Saúde",
		(d: Daily) => d.readings?.activeEnergy,
	],
	["Passos", "passos", "Apple Saúde", (d: Daily) => d.readings?.steps],
	[
		"Energia percebida",
		"/10",
		"Check-in",
		(d: Daily) => d.morning?.energy ?? d.checkin?.energy,
	],
	["Sono percebido", "/10", "Diário de sono", (d: Daily) => d.edit?.quality],
] as const;
type Value = number | null;
const known = (values: Value[]) =>
	values.filter((v): v is number => v !== null);
const mean = (values: Value[]) => {
	const ns = known(values);
	return ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : null;
};
export function Spark({
	values,
	large = false,
	label,
}: {
	values: Value[];
	large?: boolean;
	label: string;
}) {
	const fillId = useId();
	const numbers = known(values);
	if (!numbers.length) return <span className="noSeries">Sem leituras</span>;
	const low = Math.min(...numbers),
		high = Math.max(...numbers);
	const x = (i: number) => 4 + (i * 312) / Math.max(values.length - 1, 1),
		y = (v: number) =>
			high === low ? 46 : 83 - (74 * (v - low)) / (high - low);
	return (
		<svg
			className={large ? "spark large" : "spark"}
			role="img"
			aria-label={label}
			viewBox="0 0 320 92"
			preserveAspectRatio="none"
		>
			{large && (
				<defs>
					<linearGradient
						id={fillId}
						x2="0"
						y2="1"
						gradientUnits="objectBoundingBox"
					>
						<stop stopColor="currentColor" stopOpacity=".26" />
						<stop offset="1" stopColor="currentColor" stopOpacity=".01" />
					</linearGradient>
				</defs>
			)}
			{large &&
				[9, 46, 83].map((h) => (
					<path
						key={h}
						d={`M0 ${h}H320`}
						stroke="currentColor"
						opacity=".17"
						strokeDasharray="2 3"
					/>
				))}
			{values.map((v, i) => {
				if (v == null) return null;
				const previous = values[i - 1];
				return (
					<g key={x(i)}>
						{previous != null && (
							<>
								{large && (
									<path
										d={`M${x(i - 1)} ${y(previous)} L${x(i)} ${y(v)} V92 H${x(i - 1)}Z`}
										fill={`url(#${fillId})`}
									/>
								)}
								<line
									vectorEffect="non-scaling-stroke"
									x1={x(i - 1)}
									y1={y(previous)}
									x2={x(i)}
									y2={y(v)}
									stroke="currentColor"
									strokeWidth={large ? 1.9 : 6}
									strokeLinecap="round"
								/>{" "}
							</>
						)}
						<circle
							cx={x(i)}
							cy={y(v)}
							r={
								large
									? previous == null || i === values.length - 1
										? 2.4
										: 1
									: 4
							}
							fill="currentColor"
						/>
					</g>
				);
			})}
		</svg>
	);
}

export function Signals({
	days,
	open,
	expand,
	initial = 3,
}: {
	days: Daily[];
	open: (day: string) => void;
	expand?: (count: number) => void;
	initial?: number;
}) {
	const [focus, setFocus] = useState(initial);
	const [length, setLength] = useState(7);
	const [index, setIndex] = useState<number | null>(null);
	const [start, setStart] = useState("");
	const [smooth, setSmooth] = useState(false);
	const windowSize = start
		? Math.max(1, days.filter((d) => d.day >= start).length)
		: length;
	const selected = days.slice(-windowSize);
	const current = metrics[focus] ?? metrics[0];
	const [name, unit, source, get] = current;
	const values = selected.map((d) => get(d) ?? null);
	const before = days
		.slice(-2 * windowSize, -windowSize)
		.map((d) => get(d) ?? null);
	const a = mean(values),
		b = mean(before);
	const baseline = known(days.slice(-31, -1).map((d) => get(d) ?? null));
	const at = Math.min(index ?? Infinity, selected.length - 1);
	const plot = smooth
		? selected.map((_, i) => {
				const k = days.length - selected.length + i;
				return mean(
					days.slice(Math.max(0, k - 6), k + 1).map((d) => get(d) ?? null),
				);
			})
		: values;
	const point = selected[at];
	return (
		<section className="tile signals">
			<div className="bar">
				<h2>Monitor de saúde</h2>
				<select
					aria-label="Intervalo de tendências"
					value={start ? 0 : length}
					onChange={(e) => {
						const n = Number(e.target.value);
						setStart(n ? "" : (days[0]?.day ?? ""));
						setIndex(null);
						if (n) setLength(n);
						if (n > days.length / 2) expand?.(n);
					}}
				>
					{expand && <option value="0">Personalizado</option>}
					{[7, 30, 90, 365]
						.filter((n) => expand || n <= days.length)
						.map((n) => (
							<option key={n} value={n}>
								{n} dias
							</option>
						))}
				</select>
			</div>
			{start && (
				<label>
					Desde{" "}
					<input
						type="date"
						value={start}
						min={days[0]?.day}
						max={days.at(-1)?.day}
						onChange={(e) => {
							if (e.target.value && e.target.validity.valid) {
								setStart(e.target.value);
								setIndex(null);
							}
						}}
					/>
				</label>
			)}
			<div className="signalGrid">
				<div>
					<select
						className="signalName"
						aria-label="Indicador"
						value={focus}
						onChange={(e) => setFocus(Number(e.target.value))}
					>
						{metrics.map(([title, , origin], i) => (
							<option key={title + origin} value={i}>
								{title} · {origin}
							</option>
						))}
					</select>
					<div className="signalValue">
						{format(values[at] ?? null, "", 1)} <small>{unit}</small>
					</div>
					<p>
						{source} ·{" "}
						{point &&
							date(point.day, {
								day: "numeric",
								month: "short",
								year: "numeric",
							})}
					</p>
					<button
						type="button"
						className="textBtn"
						aria-pressed={smooth}
						onClick={() => setSmooth(!smooth)}
					>
						{smooth ? "Curva · média móvel de 7 dias" : "Curva · valor diário"}{" "}
						↔
					</button>
					<Spark label={name} values={plot} large />
					{point && (
						<>
							<input
								className="scrub"
								aria-label="Explorar dias"
								type="range"
								min={0}
								max={selected.length - 1}
								value={at}
								onChange={(e) => setIndex(Number(e.target.value))}
							/>
							<div className="bar">
								<small>{selected[0]?.day}</small>
								<button
									className="textBtn"
									type="button"
									onClick={() => open(point.day)}
								>
									Abrir dia ↗
								</button>
								<small>{selected.at(-1)?.day}</small>
							</div>
						</>
					)}
					<p>
						Média {format(a, ` ${unit}`, 1)} · {known(values).length}/
						{selected.length} dias com dados
					</p>
					<p>
						{a !== null && b !== null && before.length === windowSize
							? `${a > b ? "+" : ""}${format(a - b, ` ${unit}`, 1)} frente aos ${windowSize} dias anteriores (${known(before).length} com dados)`
							: "Período anterior insuficiente"}
					</p>
					<details>
						<summary>Faixa pessoal</summary>
						<p>
							Mediana pessoal {format(median(baseline), ` ${unit}`, 1)} ·{" "}
							{baseline.length} dias anteriores na janela de 30
							{baseline.length
								? ` · faixa ${format(Math.min(...baseline), "", 1)}–${format(Math.max(...baseline), "", 1)}`
								: ""}
						</p>
					</details>
				</div>
				<div className="signalList">
					{metrics.map(([title, u, origin, read], i) => {
						const series = selected.map((d) => read(d) ?? null);
						const last = series.findLastIndex((v) => v != null);
						if (last < 0 && i > 6) return null;
						return (
							<button
								type="button"
								key={title + origin}
								aria-pressed={i === focus}
								onClick={() => {
									setFocus(i);
									setIndex(null);
								}}
							>
								<span>
									{title}
									<small>
										{origin}
										{last >= 0 && last < series.length - 1
											? ` · ${selected[last]?.day}`
											: ""}
									</small>
								</span>
								<Spark label={title} values={series} />
								<b>
									{format(series[last] ?? null, "", 1)} <small>{u}</small>
								</b>
							</button>
						);
					})}
				</div>
			</div>
			<small>
				Traços indicam lacunas. SDNN e HRV Garmin têm referências separadas. Em
				Apple Saúde, usamos a fonte com mais amostras por indicador e dia.
				Confira os sinais ausentes em Fontes.
			</small>
		</section>
	);
}

export function Factors({ row, data }: { row: Daily; data: Overview }) {
	const { signals, baselines, A, B, C } = row.physiology;
	const weights = rules.weights[data.models.recovery];
	return (
		<section className="tile signals">
			<h2>O que pesou na recuperação</h2>
			{row.morning && (
				<p>
					Diário da manhã · energia {row.morning.energy}/10 · fadiga{" "}
					{row.morning.fatigue}/10
				</p>
			)}
			<div className="signalDrivers">
				{(["hrv", "rhr", "sleep", "other", "check"] as const)
					.filter((k) => weights[k] > 0)
					.map((k) => {
						const value = signals[k];
						return (
							<div key={k} className="measureRow">
								<span>
									{
										{
											hrv: "Variação entre batimentos",
											rhr: "Pulso em repouso",
											sleep: "Sono",
											other: "Respiração e temperatura",
											check: "Energia e fadiga",
										}[k]
									}
								</span>
								<strong
									data-direction={
										value === null
											? "missing"
											: value > 0
												? "up"
												: value < 0
													? "down"
													: "even"
									}
								>
									{value === null
										? "Sem leitura"
										: value > 0
											? "↑ Favoreceu"
											: value < 0
												? "↓ Reduziu"
												: "Estável"}
								</strong>
							</div>
						);
					})}
			</div>
			<details>
				<summary>Pesos e modelos de recuperação</summary>
				<p>
					Fisiológica A {format(A.value)} · Combinada B {format(B.value)} ·
					Cardíaca C {format(C.value)}
				</p>
				{(["hrv", "rhr", "sleep", "other", "check"] as const).map((k) => {
					const v = signals[k];
					return (
						<div key={k} className="measureRow">
							<span>
								{
									{
										hrv: "HRV",
										rhr: "FC de repouso",
										sleep: "Sono",
										other: "Estabilidade respiratória e térmica",
										check: "Energia e fadiga",
									}[k]
								}
							</span>
							<small>{format(weights[k] * 100, "%")} de peso</small>
							<strong>
								{weights[k] === 0
									? "Fora do modelo"
									: v === null
										? "Ausente"
										: v === 0
											? "Neutro"
											: (v > 0 ? "+" : "") + format(v * weights[k], "", 2)}
							</strong>
						</div>
					);
				})}
				<p>
					Contribuições antes da normalização. Referência com{" "}
					{baselines.logHrv.n} noites de HRV e {baselines.rhr.n} dias de FC de
					repouso. Uma HRV acima do habitual também merece contexto.
				</p>
				<a className="textBtn" href="/lab">
					Comparar e escolher modelos ↗
				</a>
			</details>
		</section>
	);
}
export function Sessions({ row, data }: { row: Daily; data: Overview }) {
	const trend = loadTrend(
		data.days.map((d) => d.load.value),
		{ maxGapDays: 2 },
	);
	const zones = data.goals?.zones ?? [50, 60, 70, 80, 90];
	return (
		<section className="tile signals">
			<h2>Esforço por sessão</h2>
			<details>
				<summary>Carga acumulada · {trend.coverage} dias consecutivos</summary>
				<p>
					Aguda (ATL) {format(trend.atl, " TRIMP", 1)} · crônica (CTL){" "}
					{format(trend.ctl, " TRIMP", 1)}
				</p>
				<p>
					Saldo (TSB) {format(trend.tsb, " TRIMP", 1)} · razão 7/28 dias (ACWR){" "}
					{format(trend.acwr, "", 2)}
				</p>
				<p>
					Médias exponenciais de 7 e 42 dias. O saldo é a diferença entre a
					carga crônica e a aguda. A razão compara médias simples. Lacunas
					interrompem a série e só o descanso confirmado vale zero.
				</p>
				<a href="/journal">Registrar descanso no diário ↗</a>
			</details>
			<p>
				{data.models.load} · FC máxima {format(data.maxHr ?? null, " bpm")} ·
				meta {format(data.goals?.strainTarget ?? null, "/21", 1)}
			</p>
			<p>
				O Strain diário transforma a soma das cargas brutas. Cobre as sessões
				com FC disponível.
			</p>
			{row.sessions.map((s, i) => {
				const score = s.scores.find((v) => v.model === data.models.load);
				return (
					<div key={s.id ?? String(i)}>
						<div className="measureRow">
							<strong>
								{row.garmin?.activities.find((a) => a.id === s.id)?.name ??
									`Sessão ${i + 1}`}
							</strong>
							<small>
								{s.estimated
									? "FC média"
									: format(s.coverage * 100, "% de série")}
							</small>
							<span>
								{format(score?.value ?? null, " TRIMP", 1)} ·{" "}
								{format(score?.strain ?? null, "/21", 1)}
							</span>
						</div>
						{s.zones && (
							<div className="zones">
								{s.zones.map((v, j) => (
									<div key={zones[j] ?? 100}>
										<small>
											{j === 0 ? `<${zones[0]}` : `≥${zones[j - 1]}`}%
										</small>
										<strong>{format(v, " min", 1)}</strong>
									</div>
								))}
							</div>
						)}
					</div>
				);
			})}
			<a className="textBtn" href="/configuracoes">
				Editar zonas e meta ↗
			</a>
		</section>
	);
}
