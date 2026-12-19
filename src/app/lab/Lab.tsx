"use client";
import { useState } from "react";
import {
	choices,
	defaults,
	type Report,
	rules,
	type Selection,
	type Settings,
	shift,
	version,
} from "@/engines/contracts";
import type { Result } from "@/engines/daily";
import { demo, demoSettings } from "./demo";
import { simulateFile } from "./local";

type Metrics = Omit<Result, "inputs">;
type Group = keyof Selection;
const names = {
	recovery: "Recuperação",
	sleep: "Sono",
	load: "Carga de treino",
};
const labels = {
	A: "A · Fisiológico",
	B: "B · Com check-in",
	C: "C · HRV e repouso",
	fixed: "Meta fixa",
	dynamic: "Meta dinâmica",
	edwards: "Edwards",
	exponential: "Exponencial",
	banister: "Banister",
};
const groups = ["recovery", "sleep", "load"] as const;
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const fmt = (v: number | null) => (v === null ? "—" : number.format(v));
const date = (s: string) => s.split("-").reverse().join("/");
function metric<G extends Group>(day: Metrics, g: G, k: Selection[G]): Report {
	return (day[g] as Record<Selection[G], Report>)[k];
}
function Curve({ points }: { points: (number | null)[] }) {
	const max = Math.max(1, ...points.map((n) => n ?? 0));
	const x = (i: number) => 6 + (i * 248) / Math.max(1, points.length - 1);
	const y = (n: number) => 52 - (n * 46) / max;
	return (
		<svg viewBox="0 0 260 60" aria-hidden="true" className="trend">
			<path
				d="M0 52H260 M0 29H260 M0 6H260"
				stroke="currentColor"
				opacity=".13"
				strokeDasharray="3 4"
			/>
			{points.map((n, i) => {
				const prev = points[i - 1];
				if (n === null) return null;
				return (
					<g key={x(i)}>
						{prev != null && (
							<line
								x1={x(i - 1)}
								y1={y(prev)}
								x2={x(i)}
								y2={y(n)}
								stroke="currentColor"
								strokeWidth="2.5"
							/>
						)}
						<circle cx={x(i)} cy={y(n)} r="3" fill="currentColor" />
					</g>
				);
			})}
		</svg>
	);
}
const factors = {
	hrv: "HRV",
	rhr: "Repouso",
	sleep: "Sono",
	other: "Estabilidade",
	check: "Check-in",
};
function Simulator({
	rows,
	model,
}: {
	rows: Metrics[];
	model: Selection["recovery"];
}) {
	const [weights, change] = useState<Record<keyof typeof factors, number>>({
		...rules.weights[model],
	});
	const keys = Object.keys(factors) as (keyof typeof factors)[];
	const total = keys.reduce((sum, k) => sum + weights[k], 0);
	const simulated = rows.map(({ recovery: { signals } }) => {
		let weight = 0,
			sum = 0;
		for (const k of keys) {
			const v = signals[k];
			if (v !== null) {
				weight += weights[k];
				sum += weights[k] * v;
			}
		}
		if (
			!total ||
			signals.hrv === null ||
			signals.rhr === null ||
			Math.round((100 * weight) / total) / 100 < rules.minSignals
		)
			return null;
		return 100 / (1 + Math.exp(-(rules.offset + (rules.slope * sum) / weight)));
	});
	return (
		<details>
			<summary>Simular pesos de Recovery · {model}</summary>
			<p>
				Simulação local. Os pesos são normalizados para 100%. A referência de
				HRV e repouso continua obrigatória.
			</p>
			<div className="controls">
				{keys.map((k) => (
					<label key={k}>
						{factors[k]} · {total ? fmt((100 * weights[k]) / total) : "—"}%
						<input
							type="range"
							min={0}
							max={100}
							value={Math.round(weights[k] * 100)}
							onChange={(e) =>
								change({ ...weights, [k]: Number(e.target.value) / 100 })
							}
						/>
					</label>
				))}
			</div>
			<button type="button" onClick={() => change({ ...rules.weights[model] })}>
				Restaurar pesos
			</button>
			<p>
				Último dia · modelo {fmt(rows.at(-1)?.recovery[model].value ?? null)} ·
				simulação {fmt(simulated.at(-1) ?? null)}
			</p>
			<Curve points={simulated} />
			<details>
				<summary>Comparação diária</summary>
				<table>
					<thead>
						<tr>
							<th>Data</th>
							<th>Modelo</th>
							<th>Simulação</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((r, i) => (
							<tr key={r.day}>
								<td>{date(r.day)}</td>
								<td>{fmt(r.recovery[model].value)}</td>
								<td>{fmt(simulated[i] ?? null)}</td>
							</tr>
						))}
					</tbody>
				</table>
			</details>
		</details>
	);
}
function Card({
	group,
	rows,
	models,
	preview,
	select,
}: {
	group: Group;
	rows: Metrics[];
	models: Selection;
	preview: Selection;
	select: (s: Selection) => void;
}) {
	const latest = rows.at(-1);
	if (!latest) return null;
	const selected = preview[group];
	const main = metric(latest, group, selected);
	const values = rows.map((d) => metric(d, group, selected).value);
	const baseline = latest.recovery.baselines;
	return (
		<section className="experiment">
			<h2>{names[group]}</h2>
			<p>
				{labels[selected]} ·{" "}
				{models[group] === selected ? "Principal" : "Em comparação"}
			</p>
			<div className="result">
				{fmt(main.value)} <small>{main.unit}</small>
			</div>
			<p>
				{fmt(main.coverage * 100)}% de cobertura · {main.confidence}
			</p>
			{values.some((n) => n !== null) ? (
				<Curve points={values} />
			) : (
				<div className="noCurve">Sem valores no período</div>
			)}
			<fieldset>
				<legend>Comparar variantes</legend>
				{choices[group].map((k) => {
					const m = metric(latest, group, k);
					return (
						<label key={k}>
							<input
								type="radio"
								name={group}
								checked={selected === k}
								onChange={() => select({ ...preview, [group]: k })}
							/>
							{labels[k]}
							<b>{fmt(m.value)}</b>
						</label>
					);
				})}
			</fieldset>
			{main.reasons.map((r) => (
				<p key={r}>{r}</p>
			))}
			{group === "recovery" && (
				<p>
					Base de 30 dias · HRV {baseline.logHrv.n} e repouso {baseline.rhr.n}.
					Mínimo de 14 dias por sinal.
				</p>
			)}
			{group === "sleep" && (
				<p>
					Meta {fmt(latest.sleep[preview.sleep].target)} min · Dívida{" "}
					{fmt(latest.sleep.debt)} min · Eficiência{" "}
					{fmt(latest.sleep.efficiency)}%
				</p>
			)}
			{group === "load" && (
				<p>
					Strain {fmt(latest.load[preview.load].strain)} / 21 · sRPE{" "}
					{fmt(latest.load.srpe.value)} UA
				</p>
			)}
		</section>
	);
}
async function post(path: string, body: object) {
	const res = await fetch(`/api/algorithms/${path}`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});
	if (!res.ok) throw Error();
	return res.json();
}
type Saved = {
	id: string;
	day: string;
	version: string;
	createdAt: string;
	configHash: string;
	retroactive?: boolean;
	results: Metrics;
};
type Props = {
	personal?: Settings;
	models: Selection;
	today: string;
	timezone: string;
	ready: boolean;
	save: boolean;
	offline: boolean;
};
export function Lab({
	personal = defaults,
	models,
	today,
	ready,
	save,
	offline,
	timezone,
}: Props) {
	const [active, setActive] = useState(models);
	const [preview, setPreview] = useState(models);
	const [source, setSource] = useState<"database" | "demo" | "file">(
		"database",
	);
	const [file, setFile] = useState<File | null>(null);
	const synthetic = source === "demo";
	const [rows, setRows] = useState<Metrics[]>([]);
	const [saved, setSaved] = useState<Saved[]>([]);
	const [message, setMessage] = useState("");
	const [busy, setBusy] = useState(false);
	const [end, setEnd] = useState(today);
	const [days, setDays] = useState(7);
	const [settings, setSettings] = useState(personal);
	const [retroactive, reprocess] = useState(true);
	function reset() {
		setRows([]);
		setMessage("");
		setSaved([]);
	}
	function update(s: Settings) {
		reset();
		setSettings(s);
	}
	function mode(next: typeof source) {
		if (next === source) return;
		const useDemo = next === "demo";
		setSource(next);
		setFile(null);
		reset();
		setPreview(active);
		setSettings(
			useDemo ? demoSettings : next === "database" ? personal : defaults,
		);
		if (useDemo) setRows(demo(shift(today, -6), today, demoSettings));
		setEnd(today);
		setDays(7);
	}
	async function run(action: "preview" | "store" | "select" | "history") {
		setBusy(true);
		setMessage("");
		try {
			if (action === "select") {
				if (source !== "database" || !ready) throw Error();
				await post("selection", preview);
				setActive(preview);
				setMessage("Modelos principais salvos.");
				return;
			}
			const from = shift(end, 1 - days);
			if (source === "file") {
				if (!file) throw Error();
				setRows(
					await simulateFile(
						file,
						from,
						end,
						new Date().toISOString(),
						timezone,
						settings,
					),
				);
				return;
			}
			if (action === "history") {
				const res = await fetch(
					`/api/metrics?${new URLSearchParams({ from, to: end })}`,
				);
				if (!res.ok) throw Error();
				const { runs } = await res.json();
				setSaved(runs);
				setMessage(
					runs.length
						? "Histórico das versões disponível abaixo."
						: "Nenhum cálculo salvo no período.",
				);
				return;
			}
			if (synthetic) {
				setRows(demo(from, end, settings));
				return;
			}
			const { results, inserted } = await post("recompute", {
				from,
				to: end,
				version,
				dryRun: action !== "store",
				retroactive,
				settings,
			});
			setRows(results);
			if (action === "store") {
				setSaved([]);
				setMessage(
					inserted
						? `Dias gravados: ${inserted}.`
						: "Resultados já registrados.",
				);
			}
		} catch {
			setRows([]);
			setMessage(
				source === "file"
					? "Confira o formato do arquivo, a data e os parâmetros."
					: "Não foi possível concluir. Confira sua sessão, as datas e os parâmetros.",
			);
		} finally {
			setBusy(false);
		}
	}
	const last = rows.at(-1);
	const changed = groups.some((k) => active[k] !== preview[k]);
	return (
		<>
			<div className="toggle">
				<button
					type="button"
					disabled={busy}
					aria-pressed={source === "database"}
					onClick={() => mode("database")}
				>
					Meus dados
				</button>
				<button
					type="button"
					disabled={busy}
					aria-pressed={source === "file"}
					onClick={() => mode("file")}
				>
					Arquivo local
				</button>
				<button
					type="button"
					disabled={busy}
					aria-pressed={synthetic}
					onClick={() => mode("demo")}
				>
					Demonstração
				</button>
			</div>
			{source === "file" ? (
				<div className="banner">
					<label>
						Dados diários em JSON (até 4 MiB)
						<input
							type="file"
							accept=".json,application/json"
							disabled={busy}
							onChange={(e) => {
								reset();
								setFile(e.target.files?.[0] ?? null);
							}}
						/>
					</label>
					<p>
						Use o formato do Lab. O cálculo ocorre neste navegador, sem envio ou
						gravação. Selecione o período do arquivo.
					</p>
				</div>
			) : synthetic ? (
				<p className="banner">
					Dados sintéticos · Simulação local. Nenhuma alteração será salva.
				</p>
			) : offline ? (
				<p role="alert">
					Banco indisponível. A demonstração funciona localmente.
				</p>
			) : !ready ? (
				<p>
					Simulação disponível. Aplique a migração 002 para salvar preferências
					e consultar o histórico.
				</p>
			) : !save ? (
				<p>
					Gravação de saúde no Neon bloqueada. Você pode simular e escolher
					modelos.
				</p>
			) : null}
			{source === "database" && (
				<div>
					<label>
						Base de cálculo
						<select
							disabled={busy}
							value={retroactive ? "reprocess" : "strict"}
							onChange={(e) => {
								reset();
								reprocess(e.target.value === "reprocess");
							}}
						>
							<option value="reprocess">Reprocessar com os dados atuais</option>
							<option value="strict">Somente dados conhecidos no dia</option>
						</select>
					</label>
					<p>
						{retroactive
							? "Inclui sincronizações tardias e correções. Base provisória a partir de 3 dias."
							: "Usa as leituras e check-ins disponíveis no fechamento de cada dia. Base mínima de 14 dias."}
					</p>
				</div>
			)}
			<form
				onSubmit={(e) => {
					e.preventDefault();
					void run("preview");
				}}
			>
				<fieldset disabled={busy} className="controls">
					<label>
						Último dia
						<input
							type="date"
							required
							min="1900-02-01"
							max={today}
							value={end}
							onChange={(e) => {
								reset();
								setEnd(e.target.value);
							}}
						/>
					</label>
					<label>
						Período
						<select
							value={days}
							onChange={(e) => {
								reset();
								setDays(Number(e.target.value));
							}}
						>
							{[1, 7, 14, 30].map((n) => (
								<option key={n} value={n}>
									{n === 1 ? "1 dia" : `${n} dias`}
								</option>
							))}
						</select>
					</label>
					<button
						className="primary"
						type="submit"
						disabled={source === "file" && !file}
					>
						{busy ? "Calculando…" : "Simular"}
					</button>
				</fieldset>
				<details>
					<summary>Parâmetros e pesos</summary>
					<fieldset className="controls" disabled={busy}>
						<label>
							Meta de sono (min)
							<input
								type="number"
								required
								min={settings.minimum}
								max={settings.maximum}
								value={settings.base || ""}
								onChange={(e) =>
									update({ ...settings, base: Number(e.target.value) })
								}
							/>
						</label>
						{(["maxHr", "restHr"] as const).map((k) => (
							<label key={k}>
								{k === "maxHr" ? "FC máxima" : "FC de repouso"} (bpm)
								<input
									type="number"
									min="1"
									max="300"
									placeholder="Sem valor"
									value={settings[k] ?? ""}
									onChange={(e) =>
										update({
											...settings,
											[k]: e.target.value ? Number(e.target.value) : null,
										})
									}
								/>
							</label>
						))}
						<label>
							Banister (a / b)
							<select
								value={settings.banister ?? ""}
								onChange={(e) =>
									update({
										...settings,
										banister: (e.target.value || null) as Settings["banister"],
									})
								}
							>
								<option value="">Desativado</option>
								<option value="first">0,64 / 1,92</option>
								<option value="second">0,86 / 1,67</option>
							</select>
						</label>
						{choices.load.map((k) => (
							<label key={k}>
								Referência · {labels[k]}
								<input
									type="number"
									placeholder="TRIMP para Strain 14"
									min=".01"
									step=".01"
									max="100000"
									value={settings.references[k] ?? ""}
									onChange={(e) =>
										update({
											...settings,
											references: {
												...settings.references,
												[k]: e.target.value ? Number(e.target.value) : null,
											},
										})
									}
								/>
							</label>
						))}
					</fieldset>
					<p>
						Pesos de HRV, repouso, sono, estabilidade e check-in, nessa ordem.
					</p>
					<p>
						A · 50 / 25 / 15 / 10 / 0%　 B · 35 / 20 / 25 / 5 / 15%　 C · 60 /
						40 / 0 / 0 / 0%
					</p>
					<p>
						O modelo B redistribui os pesos se faltar o check-in. A carga exige
						sessões identificadas e ao menos 80% de cobertura em cada uma.
					</p>
				</details>
			</form>
			<div role="status">{message && <p className="banner">{message}</p>}</div>
			{last ? (
				<>
					<p className="period">
						{date(last.day)} ·{" "}
						{synthetic
							? "Exemplo sintético"
							: source === "file"
								? "Arquivo local"
								: "Meus dados"}
					</p>
					<Simulator
						key={preview.recovery}
						rows={rows}
						model={preview.recovery}
					/>
					<div className="cards">
						{groups.map((g) => (
							<Card
								key={g}
								group={g}
								rows={rows}
								models={active}
								preview={preview}
								select={setPreview}
							/>
						))}
					</div>
					<details>
						<summary>Detalhes do sono</summary>
						<p>
							Sono {fmt(last.sleep.minutes)} min · Na cama{" "}
							{fmt(last.sleep.inBed)} min · Vigília após adormecer{" "}
							{fmt(last.sleep.waso)} min · Cochilos {fmt(last.sleep.nap)} min
						</p>
						<p>
							Estágios estimados em minutos · Leve {fmt(last.sleep.light)} ·
							Profundo {fmt(last.sleep.deep)} · REM {fmt(last.sleep.rem)}
						</p>
						<p>
							Variação do ponto médio {fmt(last.sleep.schedule.variability)} min
							em {last.sleep.schedule.count} noites · Jet lag social{" "}
							{fmt(last.sleep.schedule.socialJetlag)} min
						</p>
					</details>
					<details>
						<summary>Valores diários das variantes escolhidas</summary>
						<table>
							<thead>
								<tr>
									<th>Dia</th>
									<th>Recup.</th>
									<th>Sono %</th>
									<th>TRIMP</th>
								</tr>
							</thead>
							<tbody>
								{rows.map((d) => (
									<tr key={d.day}>
										<td>{date(d.day).slice(0, 5)}</td>
										{groups.map((g) => (
											<td key={g}>{fmt(metric(d, g, preview[g]).value)}</td>
										))}
									</tr>
								))}
							</tbody>
						</table>
					</details>
				</>
			) : (
				<p className="empty">
					Clique em Simular para comparar o período ou abra a demonstração para
					explorar um exemplo.
				</p>
			)}
			{source === "database" && ready && (
				<div className="actions">
					{changed && last && (
						<button type="button" disabled={busy} onClick={() => run("select")}>
							Confirmar modelos principais
						</button>
					)}
					{save && last && (
						<button type="button" disabled={busy} onClick={() => run("store")}>
							Recalcular e salvar período
						</button>
					)}
					<button
						type="button"
						disabled={busy || !end}
						onClick={() => run("history")}
					>
						Ver histórico salvo
					</button>
				</div>
			)}
			{saved.map((r) => (
				<details key={r.id}>
					<summary>
						{date(r.day)} · {r.retroactive ? "Reprocessado" : "Histórico"} · v
						{r.version} · {r.configHash.slice(0, 8)} ·{" "}
						{new Date(r.createdAt).toLocaleString("pt-BR")}
					</summary>
					{groups.map((g) => (
						<p key={g}>
							{names[g]} ·{" "}
							{choices[g]
								.map(
									(k) => `${labels[k]} ${fmt(metric(r.results, g, k).value)}`,
								)
								.join(" · ")}
						</p>
					))}
				</details>
			))}
		</>
	);
}
