"use client";

import { useEffect, useState } from "react";
import { shift } from "@/engines/contracts";
import {
	association,
	average,
	type Metric,
	reportMetrics,
} from "@/engines/insights";
import {
	type DiaryEntry,
	diaryInput,
	type InsightsReport,
	type ReportDay,
} from "@/validation/insights";
import { Spark } from "../dashboard/Signals";
import { useVisibleTab } from "../useVisibleTab";
import { CoachPanel } from "./CoachPanel";

const format = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const decimal = new Intl.NumberFormat("pt-BR", {
	maximumFractionDigits: 2,
	minimumFractionDigits: 2,
});
const metrics = Object.keys(reportMetrics) as Metric[];
const display = (value: number | null) =>
	value === null ? "—" : format.format(value);

function exportCsv(days: ReportDay[]) {
	const header = [
		"data",
		"sono_min",
		"energia_0_10",
		"fadiga_0_10",
		"recovery_pontos",
		"treinos",
		"srpe_ua",
		"calorias_registradas_kcal",
		"calorias_parciais",
		"agua_ml",
		"creatina_g",
		"strain",
		"volume_kg",
		"series",
		"bateria",
		"peso_kg",
		"cintura_cm",
		"gordura_pct",
	];
	const csv = [
		header.join(","),
		...days.map((day) =>
			[
				day.day,
				day.sleepMinutes,
				day.energy,
				day.fatigue,
				day.recovery,
				day.workouts,
				day.srpe,
				day.calories,
				day.incompleteCalories ? "sim" : "",
				day.waterMl,
				day.creatineG,
				day.strain,
				day.volumeKg,
				day.workingSets,
				day.battery,
				day.weightKg,
				day.waistCm,
				day.bodyFatPct,
			].join(","),
		),
	].join("\n");
	const url = URL.createObjectURL(
		new Blob([csv], { type: "text/csv;charset=utf-8" }),
	);
	const link = document.createElement("a");
	link.href = url;
	link.download = "health-os-relatorio.csv";
	link.click();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function emptyDay(day: string): ReportDay {
	return {
		day,
		entry: null,
		sleepMinutes: null,
		energy: null,
		fatigue: null,
		recovery: null,
		workouts: null,
		srpe: null,
		calories: null,
		mealCount: 0,
		incompleteCalories: false,
		waterMl: null,
		creatineG: null,
	};
}
function DiaryForm({
	day,
	entry,
	save,
	busy,
}: {
	day: string;
	entry: DiaryEntry | null;
	save: (input: unknown) => Promise<void>;
	busy: boolean;
}) {
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				const data = new FormData(event.currentTarget);
				const caffeine = String(data.get("caffeine") ?? "");
				void save({
					day,
					previous: entry?.revision ?? 0,
					text: data.get("notes"),
					rest: data.has("rest"),
					caffeineMg: caffeine ? Number(caffeine) : null,
				});
			}}
		>
			<fieldset disabled={busy}>
				<legend>Anotações de {day}</legend>
				<label>
					Como foi o dia?
					<textarea
						name="notes"
						maxLength={2000}
						rows={4}
						defaultValue={entry?.text ?? ""}
					/>
				</label>
				<div className="controls">
					<label>
						Cafeína registrada (mg)
						<input
							name="caffeine"
							type="number"
							min="0"
							max="5000"
							defaultValue={entry?.caffeineMg ?? undefined}
						/>
					</label>
					<label>
						Confirmei um dia sem treino{" "}
						<input
							className="warmup"
							name="rest"
							type="checkbox"
							defaultChecked={entry?.rest ?? false}
						/>
					</label>
				</div>
				<button className="primary" type="submit">
					Salvar diário
				</button>
			</fieldset>
		</form>
	);
}
export function Insights({ today }: { today: string }) {
	const [end, setEnd] = useState(today);
	const [days, setDays] = useState<7 | 30>(7);
	const [selected, setSelected] = useState(today);
	const [data, setData] = useState<InsightsReport | null>(null);
	const [local, setLocal] = useState<Record<string, DiaryEntry>>({});
	const [loading, setLoading] = useState(true);
	const [busy, setBusy] = useState(false);
	const [notice, setNotice] = useState("");
	const [tab, setTab] = useState<"diary" | "report" | "patterns" | "coach">(
		"diary",
	);
	useVisibleTab(tab);
	useEffect(() => {
		if (new URLSearchParams(window.location.search).get("tab") === "coach") {
			setTab("coach");
		}
	}, []);
	useEffect(() => {
		const controller = new AbortController();
		setLoading(true);
		async function read() {
			try {
				const response = await fetch(
					`/api/insights?end=${encodeURIComponent(end)}&days=${days}`,
					{ cache: "no-store", signal: controller.signal },
				);
				if (response.status === 401) {
					window.location.replace("/");
					return;
				}
				if (!response.ok) throw Error();
				const result = await response.json();
				if (!controller.signal.aborted) setData(result);
			} catch {
				if (!controller.signal.aborted) {
					setData(null);
					setNotice(
						"Os registros da conta não puderam ser carregados. Você pode fazer anotações temporárias.",
					);
				}
			} finally {
				if (!controller.signal.aborted) setLoading(false);
			}
		}
		void read();
		return () => controller.abort();
	}, [end, days]);
	const visible = data?.end === end && data.days === days ? data : null;
	const rows = Array.from({ length: days * 2 }, (_, index) => {
		const date = shift(end, index - days * 2 + 1);
		const item =
			visible?.entries.find((entry) => entry.day === date) ?? emptyDay(date);
		const entry = local[date] ?? item.entry;
		if (!entry || !local[date]) return item;
		const workouts =
			item.workouts === 0 || item.workouts === null
				? entry.rest
					? 0
					: null
				: item.workouts;
		return {
			...item,
			logged: true,
			entry,
			workouts,
			srpe: workouts === 0 ? 0 : item.workouts === 0 ? null : item.srpe,
		};
	});
	const current = rows.slice(-days);
	const previous = rows.slice(0, days);
	const prs = current.flatMap((d) =>
		(d.strengthBests ?? []).flatMap((x) =>
			x.previous !== null && x.kg > x.previous ? [{ ...x, day: d.day }] : [],
		),
	);
	const changes = metrics
		.flatMap((metric) => {
			const a = average(current, metric),
				b = average(previous, metric);
			if (
				a.value === null ||
				!b.value ||
				a.n < 3 ||
				b.n < 3 ||
				a.value === b.value
			)
				return [];
			return [{ metric, delta: (100 * (a.value - b.value)) / b.value }];
		})
		.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))
		.slice(0, 3);
	const selectedEntry =
		current.find((item) => item.day === selected)?.entry ?? null;

	async function save(value: unknown) {
		const parsed = diaryInput.safeParse(value);
		if (!parsed.success) {
			setNotice("Confira a anotação e o valor de cafeína.");
			return;
		}
		const { previous, ...input } = parsed.data;
		setBusy(true);
		setNotice("");
		try {
			if (visible?.canSave && !local[input.day]) {
				const response = await fetch("/api/insights", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(parsed.data),
				});
				if (response.status === 401) {
					window.location.replace("/");
					return;
				}
				if (response.status === 409) {
					setNotice(
						"O diário foi alterado em outra aba. Recarregue antes de editar.",
					);
					return;
				}
				if (!response.ok) throw Error();
				const { entry } = (await response.json()) as { entry: DiaryEntry };
				setData(
					(latest) =>
						latest && {
							...latest,
							entries: latest.entries.map((item) => {
								if (item.day !== entry.day) return item;
								const workouts =
									item.workouts === 0 || item.workouts === null
										? entry.rest
											? 0
											: null
										: item.workouts;
								return {
									...item,
									logged: true,
									entry,
									workouts,
									srpe:
										workouts === 0 ? 0 : item.workouts === 0 ? null : item.srpe,
								};
							}),
						},
				);
				setNotice("Anotação salva.");
			} else {
				setLocal((items) => ({
					...items,
					[input.day]: { ...input, revision: previous + 1 },
				}));
				setNotice("Anotação guardada nesta aba.");
			}
		} catch {
			setNotice("Não foi possível confirmar o salvamento. Tente novamente.");
		} finally {
			setBusy(false);
		}
	}

	const patterns = [
		{
			label: "Sono e energia no mesmo dia",
			...association(current, "sleepMinutes", "energy", 0),
		},
		{
			label: "Carga percebida e sono no dia seguinte",
			...association(current, "srpe", "sleepMinutes", 1),
		},
	] as const;
	return (
		<>
			<nav className="toggle" aria-label="Seções do diário">
				<button
					type="button"
					aria-pressed={tab === "diary"}
					onClick={() => setTab("diary")}
				>
					Diário
				</button>
				<button
					type="button"
					aria-pressed={tab === "report"}
					onClick={() => setTab("report")}
				>
					Relatório
				</button>
				<button
					type="button"
					aria-pressed={tab === "patterns"}
					onClick={() => setTab("patterns")}
				>
					Insights
				</button>
				<button
					type="button"
					aria-pressed={tab === "coach"}
					onClick={() => setTab("coach")}
				>
					Assistente
				</button>
			</nav>
			{tab !== "coach" && (
				<>
					<div className="controls">
						<label>
							Último dia do período
							<input
								type="date"
								min="1900-03-01"
								max={today}
								value={end}
								disabled={busy}
								onChange={(e) => {
									if (e.target.validity.valid && e.target.value) {
										setEnd(e.target.value);
										setSelected(e.target.value);
									}
								}}
							/>
						</label>
						<label>
							Período
							<select
								value={days}
								disabled={busy}
								onChange={(e) => {
									setDays(e.target.value === "30" ? 30 : 7);
									setSelected(end);
								}}
							>
								<option value="7">7 dias</option>
								<option value="30">30 dias</option>
							</select>
						</label>
					</div>
					<p role="status">
						{loading
							? "Carregando registros…"
							: notice ||
								(visible?.canSave
									? "Diário privado. As anotações são salvas na conta."
									: "As novas anotações ficam na memória desta aba.")}
					</p>
				</>
			)}
			{tab === "diary" && (
				<>
					<div className="controls">
						<label>
							Dia da anotação
							<select
								value={selected}
								disabled={busy}
								onChange={(e) => setSelected(e.target.value)}
							>
								{[...current].reverse().map((item) => (
									<option key={item.day} value={item.day}>
										{item.day}
									</option>
								))}
							</select>
						</label>
					</div>
					<DiaryForm
						key={`${selected}-${selectedEntry?.revision ?? 0}`}
						day={selected}
						entry={selectedEntry}
						save={save}
						busy={busy || loading}
					/>
					<h2>Linha do tempo</h2>
					{[...current].reverse().map((item) => (
						<details key={item.day}>
							<summary>
								{item.day} ·{" "}
								{item.workouts === null
									? "treino sem registro"
									: `${item.workouts} treinos`}{" "}
								·{" "}
								{item.mealCount
									? `${item.mealCount} refeições`
									: "alimentação sem registro"}
							</summary>
							<p>
								Sono {display(item.sleepMinutes)} min · Energia{" "}
								{display(item.energy)} · Água {display(item.waterMl)} mL ·
								Creatina {display(item.creatineG)} g
							</p>
							{item.entry?.text && (
								<p className="diary-text">{item.entry.text}</p>
							)}
							{item.entry?.caffeineMg != null && (
								<p>Cafeína registrada {item.entry.caffeineMg} mg</p>
							)}
							<div className="actions">
								<button type="button" onClick={() => setSelected(item.day)}>
									Editar dia {item.day}
								</button>
							</div>
						</details>
					))}
				</>
			)}
			{tab === "report" && (
				<section>
					<h2>Resumo do período</h2>
					<div className="trendTiles">
						{(["recovery", "sleepMinutes", "energy"] as const).map((key) => {
							const series = current.map((d) => d[key]);
							const values = series.filter((v) => v !== null);
							const avg = values.reduce((sum, n) => sum + n, 0) / values.length;
							const label =
								key === "recovery"
									? "Recuperação"
									: key === "sleepMinutes"
										? "Sono"
										: "Energia";
							return (
								<div key={key}>
									<small>{label}</small>
									<b>
										{values.length
											? key === "sleepMinutes"
												? Math.floor(Math.round(avg) / 60) +
													"h " +
													(Math.round(avg) % 60) +
													"min"
												: display(avg)
											: "—"}
									</b>
									<Spark values={series} label={label} />
									<small>
										Média · {values.length}/{days} dias
									</small>
								</div>
							);
						})}
					</div>
					{changes.length > 0 && (
						<>
							<h3>Maiores variações relativas</h3>
							<p>Mínimo de três dias com dados em cada período.</p>
							{changes.map(({ metric, delta }) => (
								<p key={metric}>
									{reportMetrics[metric].name} · {delta > 0 ? "+" : ""}
									{display(delta)}%
								</p>
							))}
						</>
					)}
					{prs.length > 0 && (
						<>
							<h3>Recordes de carga sem aquecimento</h3>
							{prs.map((x) => (
								<p key={x.day + x.exercise}>
									<a href={`/?view=calendar&day=${x.day}`}>{x.day}</a> ·{" "}
									{x.exercise} · {display(x.previous)} → {display(x.kg)} kg
								</p>
							))}
						</>
					)}

					<p>
						{current.at(0)?.day} a {end} ·{" "}
						{current.filter((d) => d.logged).length}/{days} dias de diário ·{" "}
						{current.filter((d) => d.mealCount).length}/{days} dias com
						refeições
					</p>
					<p>
						{current.reduce((n, d) => n + (d.workouts ?? 0), 0)} sessões manuais
						registradas{" "}
						{Object.entries(
							Object.groupBy(
								current.flatMap((d) => d.modalities ?? []),
								(m) => m,
							),
						).map(([k, v]) => (
							<span key={k}>
								{" "}
								·{" "}
								{(
									{
										strength: "Musculação",
										jiu: "Jiu-Jitsu",
										cardio: "Cardio",
									} as Record<string, string>
								)[k] ?? k}{" "}
								({v?.length})
							</span>
						))}
					</p>
					<div className="actions">
						<a href="/configuracoes?tab=body">Evolução corporal</a>
						<a href="/treinos#historico">Progressão e recordes</a>
						<a href="/journal">Hábitos</a>
						<a href={`/?day=${end}&view=recovery`}>Monitor de saúde</a>
					</div>
					<p>
						As médias usam os dias com valor disponível. Calorias e água
						representam apenas quantidades registradas.
					</p>
					<div className="insights-table">
						<table>
							<thead>
								<tr>
									<th>Indicador</th>
									<th>Atual</th>
									<th>Anterior</th>
									<th>Variação</th>
								</tr>
							</thead>
							<tbody>
								{metrics.map((key) => {
									const info = reportMetrics[key],
										a = average(current, key),
										b = average(previous, key);
									return (
										<tr key={key}>
											<th scope="row">
												{info.name} ({info.unit})
											</th>
											<td>
												{display(a.value)} · {a.n}/{a.days} dias
											</td>
											<td>
												{display(b.value)} · {b.n}/{b.days} dias
											</td>
											<td>
												{a.value !== null && b.value !== null
													? display(a.value - b.value)
													: "—"}
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
					{current.some((item) => item.incompleteCalories) && (
						<p>Alguns dias têm refeições com calorias incompletas.</p>
					)}
					<div className="actions">
						<button
							type="button"
							disabled={loading}
							onClick={() => exportCsv(current)}
						>
							Baixar CSV do período
						</button>
						<button
							type="button"
							disabled={loading}
							onClick={() => {
								const link = document.createElement("a");
								link.href = URL.createObjectURL(
									new Blob([JSON.stringify(current)], {
										type: "application/json",
									}),
								);
								link.download = "health-os-relatorio.json";
								link.click();
								window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
							}}
						>
							Baixar JSON
						</button>
						<button
							type="button"
							disabled={loading}
							onClick={() => window.print()}
						>
							Imprimir ou salvar PDF
						</button>
					</div>
				</section>
			)}
			{tab === "patterns" && (
				<section>
					<h2>Associações nos seus dados</h2>
					<p>
						São necessários pelo menos 10 pares válidos. Uma associação pode
						refletir outros fatores ou o padrão de registro.
					</p>
					{patterns.map((pattern) => (
						<article className="nutrition-card" key={pattern.label}>
							<h3>{pattern.label}</h3>
							<p>
								{pattern.n} pares observados ·{" "}
								{pattern.value === null
									? "Sem estimativa"
									: Math.abs(pattern.value) < 0.2
										? "Sem direção clara"
										: pattern.value > 0
											? "Tendem a variar juntos"
											: "Tendem a variar em sentidos opostos"}
							</p>
							{pattern.value === null ? (
								<p>
									A estimativa exige variação nos dois indicadores. Use 30 dias
									para ampliar o período observado.
								</p>
							) : (
								<details>
									<summary>Detalhes do cálculo</summary>ρ ={" "}
									{decimal.format(pattern.value)}
									{pattern.range && (
										<p>
											Faixa de sensibilidade ao retirar blocos de três dias:{" "}
											{decimal.format(pattern.range.min)} a{" "}
											{decimal.format(pattern.range.max)}.
										</p>
									)}
								</details>
							)}
						</article>
					))}
					<p>
						Cálculo por postos de Spearman. A faixa mostra sensibilidade à
						seleção de dias, sem estimar causalidade.
					</p>
				</section>
			)}
			{tab === "coach" && <CoachPanel today={today} />}
		</>
	);
}
