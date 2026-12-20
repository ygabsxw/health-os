"use client";

import { useState } from "react";
import { localDay } from "@/engines/contracts";
import { trainingSummary } from "@/engines/training";
import {
	type Command,
	importKey,
	matches,
	type TrainingExtras,
} from "@/validation/training";
import type { Workout } from "@/validation/workouts";
import { Calendar } from "./Calendar";
import { MuscleReadiness } from "./MuscleReadiness";

import type { TrainingSection } from "./Training";
export function TrainingHistory({
	section,
	records,
	extras,
	busy,
	change,
	reuse,
	timezone,
}: {
	section: TrainingSection;
	records: Workout[];
	extras: TrainingExtras;
	busy: boolean;
	change: (commands: Command[]) => Promise<boolean>;
	reuse: (entry: Workout, edit?: boolean) => void;
	timezone: string;
}) {
	const {
		records: best,

		loads,
	} = trainingSummary(records, Date.now());
	const [importStatus, setImportStatus] = useState("");
	const [loading, setLoading] = useState(false);
	const [name, setName] = useState("");
	const [templateSession, setTemplateSession] = useState("");
	const [choices, setChoices] = useState<Record<string, string>>({});
	const [showLinked, setShowLinked] = useState(false);
	const [page, setPage] = useState(0);
	const [date, setDate] = useState("");
	const candidates = extras.imports
		.filter(
			(item) =>
				(showLinked || !extras.links[importKey(item)]) &&
				(!date || date === item.day),
		)
		.sort(
			(a, b) =>
				b.day.localeCompare(a.day) ||
				(b.start ?? "").localeCompare(a.start ?? ""),
		);
	const offset = Math.min(
		page * 10,
		Math.max(0, Math.floor((candidates.length - 1) / 10) * 10),
	);
	const manual = records.map((s) => ({
		s,
		day: localDay(new Date(s.startedAt), timezone),
	}));
	const found = records.find((r) => r.id === templateSession);
	return (
		<>
			<details hidden={section !== "fichas"}>
				<summary>Criar a partir de uma sessão e organizar fichas</summary>
				<p>
					Salve uma sessão como modelo para preencher o formulário em outro dia.
				</p>
				<div className="controls">
					<label>
						Sessão
						<select
							value={templateSession}
							onChange={(e) => setTemplateSession(e.target.value)}
						>
							<option value="">Selecione</option>
							{records.slice(0, 50).map((r) => (
								<option key={r.id} value={r.id}>
									{new Date(r.startedAt).toLocaleString("pt-BR")} ·{" "}
									{r.kind === "jiu" ? "Jiu-Jitsu" : "Musculação"}
								</option>
							))}
						</select>
					</label>
					<label>
						Nome da nova ficha
						<input
							value={name}
							onChange={(e) => setName(e.target.value)}
							maxLength={80}
						/>
					</label>
					<button
						type="button"
						className="primary"
						disabled={!found || !name.trim() || busy}
						onClick={async () => {
							if (
								found &&
								(await change([
									{
										category: "template",
										key: crypto.randomUUID(),
										value: { name: name.trim(), workout: found },
									},
								]))
							)
								setName("");
						}}
					>
						Criar ficha da sessão
					</button>
				</div>
				{extras.templates.map((t) => (
					<div className="actions" key={t.key}>
						<button
							type="button"
							disabled={busy}
							onClick={() => reuse(t.workout)}
						>
							Usar {t.name}
						</button>
						<button
							type="button"
							disabled={busy}
							onClick={() =>
								change([
									{
										category: "template",
										key: crypto.randomUUID(),
										value: {
											name: `${t.name} · cópia`.slice(0, 80),
											workout: t.workout,
										},
									},
								])
							}
						>
							Duplicar
						</button>
						<button
							type="button"
							disabled={busy}
							onClick={() =>
								change([
									{
										category: "delete",
										key: t.key,
										value: { kind: "template", deleted: true },
									},
								])
							}
						>
							Excluir ficha
						</button>
						<details>
							<summary>Organizar ficha</summary>
							<form
								className="controls"
								onSubmit={(e) => {
									e.preventDefault();
									const fields = new FormData(e.currentTarget);
									void change([
										{
											category: "template",
											key: t.key,
											value: {
												name: String(fields.get("title")),
												order: Number(fields.get("order")),
												workout:
													records.find((r) => r.id === fields.get("base")) ??
													t.workout,
											},
										},
									]);
								}}
							>
								<label>
									Nome
									<input
										name="title"
										required
										maxLength={80}
										defaultValue={t.name}
									/>
								</label>
								<label>
									Ordem
									<input
										name="order"
										type="number"
										required
										min={0}
										max={999}
										defaultValue={t.order ?? 999}
									/>
								</label>
								<label>
									Atualizar séries a partir de
									<select name="base">
										<option value="">Manter atuais</option>
										{records.map((r) => (
											<option key={r.id} value={r.id}>
												{r.kind === "strength" ? "Musculação" : "Jiu-Jitsu"} ·{" "}
												{new Date(r.startedAt).toLocaleString("pt-BR")}
											</option>
										))}
									</select>
								</label>
								<button type="submit" disabled={busy}>
									Atualizar ficha
								</button>
							</form>
						</details>
					</div>
				))}
			</details>
			<details hidden={section !== "historico"}>
				<summary>Recordes de musculação</summary>
				<dl>
					{Object.entries(loads).map(([kind, stats]) => (
						<div key={kind}>
							<dt>
								{kind === "strength"
									? "Musculação"
									: kind === "gi"
										? "Jiu-Jitsu Gi"
										: "Jiu-Jitsu No-Gi"}
							</dt>
							<dd>
								{stats.count} sessões nos últimos 7 dias ·{" "}
								{stats.rated ? stats.srpe : "—"} UA de sRPE ({stats.rated} com
								esforço informado)
							</dd>
						</div>
					))}
				</dl>
				{!best.length ? (
					<p>Registre séries de trabalho com carga para ver recordes.</p>
				) : (
					<table>
						<thead>
							<tr>
								<th>Exercício</th>
								<th>Maior carga</th>
								<th>1 RM real</th>
								<th>1 RM estimado</th>
							</tr>
						</thead>
						<tbody>
							{best.map((r) => (
								<tr key={r.exercise}>
									<th scope="row">{r.exercise}</th>
									<td>{r.kg} kg</td>
									<td>{r.one === null ? "—" : `${r.one} kg`}</td>
									<td>
										{r.estimate === null ? "—" : `${r.estimate.toFixed(1)} kg`}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				)}
				<p>
					Estimativa de Epley em séries de trabalho de 2 a 10 repetições. Base
					de até 500 sessões persistidas mais os registros da aba.
				</p>
			</details>
			<div hidden={section !== "musculos"}>
				<MuscleReadiness
					records={records}
					extras={extras}
					busy={busy}
					change={change}
					timezone={timezone}
				/>
			</div>
			<div hidden={section !== "calendario"}>
				<Calendar
					records={records}
					extras={extras}
					change={change}
					busy={busy}
					reuse={reuse}
					timezone={timezone}
				/>
			</div>
			<details
				open={section === "vinculos"}
				hidden={section !== "vinculos"}
				id="vinculos"
			>
				<summary>Reconciliar com Garmin e Apple Saúde</summary>
				<p>
					O arquivo fica no dispositivo. Só os resumos dos treinos são
					importados, sem coordenadas. Guarde os originais. Use ZIP com
					export.xml, GPX com uma trilha e horários ou FIT com sessões. Até 500
					atividades por seleção.
				</p>
				<label>
					Apple Saúde XML/ZIP (até 512 MiB) ou FIT/GPX (até 8 MiB)
					<input
						type="file"
						accept=".xml,.zip,.fit,.gpx"
						disabled={busy || loading}
						onChange={async (e) => {
							const file = e.target.files?.[0];
							e.target.value = "";
							if (!file) return;
							setLoading(true);
							try {
								setImportStatus("Lendo atividades neste dispositivo…");
								const { readActivities } = await import("./imports");
								const all = await readActivities(file, timezone);
								const known = new Set(extras.imports.map(importKey));
								const fresh = all.filter((i) => !known.has(importKey(i)));
								let count = 0;
								for (; count < Math.min(500, fresh.length); ) {
									const batch = fresh.slice(count, count + 50);
									setImportStatus(`Importando ${count} de ${fresh.length}…`);
									if (
										!(await change(
											batch.map((value) => ({ category: "import", value })),
										))
									) {
										setImportStatus(
											`Importação interrompida após ${count} atividades. Aguarde um minuto e selecione o arquivo novamente.`,
										);
										return;
									}
									count += batch.length;
								}
								setPage(0);
								setDate("");
								setImportStatus(
									count
										? (count === 1
												? "1 atividade importada."
												: `${count} atividades importadas.`) +
												(fresh.length > count
													? ` Restam ${fresh.length - count}. Selecione o arquivo novamente para continuar.`
													: "")
										: "Nenhuma atividade nova encontrada.",
								);
							} catch {
								setImportStatus(
									"Não foi possível ler as atividades deste arquivo. Confira o formato e o limite do arquivo.",
								);
							} finally {
								setLoading(false);
							}
						}}
					/>
				</label>
				<p role="status">{importStatus}</p>
				<p>
					O vínculo reúne referências ao mesmo treino. As atividades importadas
					mantêm seus dados de origem. Os totais usam a sessão manual uma única
					vez.
				</p>
				<button
					className="text-link"
					type="button"
					onClick={() => {
						setPage(0);
						setShowLinked((v) => !v);
					}}
				>
					{showLinked
						? "Ocultar vínculos concluídos"
						: "Mostrar vínculos concluídos"}
				</button>
				{!extras.imports.length && (
					<p>
						Sem atividades importadas. Os registros Garmin aparecem após
						sincronizar o endpoint de atividades.
					</p>
				)}
				<div className="controls">
					<label>
						Data da atividade
						<input
							type="date"
							value={date}
							onChange={(e) => {
								setDate(e.target.value);
								setPage(0);
							}}
						/>
					</label>
					<button
						type="button"
						disabled={!offset}
						onClick={() => setPage(offset / 10 - 1)}
					>
						Anteriores
					</button>
					<span>
						{candidates.length
							? `${offset + 1}–${Math.min(candidates.length, offset + 10)} de ${candidates.length}`
							: "Nenhuma atividade neste filtro"}
					</span>
					<button
						type="button"
						disabled={offset + 10 >= candidates.length}
						onClick={() => setPage(offset / 10 + 1)}
					>
						Próximas
					</button>
				</div>
				{candidates.slice(offset, offset + 10).map((item) => {
					const key = importKey(item),
						linked = extras.links[key];
					const sorted = manual
						.filter(({ s }) => !item.kind || item.kind === s.kind)
						.map(({ s, day }) => ({ s, match: matches(item, s, day) }))
						.sort((a, b) => Number(b.match) - Number(a.match));
					return (
						<article className="training-import" key={key}>
							<h3>
								{extras.labels?.[key] ?? item.label} · {item.source} ·{" "}
								{item.day}{" "}
								{item.start &&
									new Date(item.start).toLocaleTimeString("pt-BR", {
										timeZone: timezone,
									})}{" "}
								· {(item.seconds / 60).toFixed(1)} min
							</h3>
							{linked ? (
								<button
									type="button"
									disabled={busy}
									onClick={() =>
										void change([{ category: "link", key, value: null }])
									}
								>
									Desfazer vínculo
								</button>
							) : !sorted.length ? (
								<p>
									Nenhuma sessão compatível. Para vincular esta atividade,
									registre o mesmo treino na aba Registrar.
								</p>
							) : (
								<div className="controls">
									<label>
										Sessão registrada
										<select
											aria-label={`Sessão para ${item.label} ${item.day}`}
											value={choices[key] ?? ""}
											onChange={(e) =>
												setChoices({ ...choices, [key]: e.target.value })
											}
										>
											<option value="">Selecione</option>
											{sorted.map(({ s, match }) => (
												<option key={s.id} value={s.id}>
													{match ? "Sugestão · " : ""}
													{new Date(s.startedAt).toLocaleString("pt-BR", {
														timeZone: timezone,
													})}{" "}
													· {s.kind === "strength" ? "Musculação" : "Jiu-Jitsu"}
												</option>
											))}
										</select>
									</label>
									<button
										type="button"
										className="primary"
										disabled={busy || !choices[key]}
										onClick={() => {
											const value = choices[key];
											if (value)
												void change([{ category: "link", key, value }]);
										}}
									>
										Confirmar vínculo
									</button>
								</div>
							)}
						</article>
					);
				})}
			</details>
		</>
	);
}
