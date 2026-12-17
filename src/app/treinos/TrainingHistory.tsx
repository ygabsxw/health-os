"use client";

import { useState } from "react";
import { localDay } from "@/engines/contracts";
import {
	anterior,
	muscles,
	posterior,
	trainingSummary,
} from "@/engines/training";
import {
	type Command,
	importKey,
	matches,
	type TrainingExtras,
} from "@/validation/training";
import type { Workout } from "@/validation/workouts";
import { appleWorkouts } from "./apple";

export function TrainingHistory({
	records,
	extras,
	busy,
	change,
	reuse,
	timezone,
}: {
	records: Workout[];
	extras: TrainingExtras;
	busy: boolean;
	change: (commands: Command[]) => Promise<boolean>;
	reuse: (entry: Workout, edit?: boolean) => void;
	timezone: string;
}) {
	const {
		records: best,
		regions,
		loads,
	} = trainingSummary(records, Date.now());
	const [importStatus, setImportStatus] = useState("");
	const [loading, setLoading] = useState(false);
	const [name, setName] = useState("");
	const [templateSession, setTemplateSession] = useState("");
	const [choices, setChoices] = useState<Record<string, string>>({});
	const [showLinked, setShowLinked] = useState(false);
	const found = records.find((r) => r.id === templateSession);
	return (
		<>
			<details>
				<summary>Templates de treino</summary>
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
						Nome do template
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
						Salvar template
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
					</div>
				))}
			</details>
			<details>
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
			<details>
				<summary>Mapa muscular</summary>
				<div className="muscle-map">
					{[anterior, posterior].map((side, i) => (
						<section key={side[0]}>
							<h3>{i === 0 ? "Anterior" : "Posterior"}</h3>
							<dl>
								{side.map((k) => {
									const m = regions.get(k);
									return (
										<div key={k}>
											<dt>{muscles[k]}</dt>
											<dd>
												{m?.sets
													? `${m.sets} séries equivalentes · residual estimado ${m.residual.toFixed(1)} (linear ${m.linear.toFixed(1)})`
													: "Sem séries mapeadas"}
												{m?.unweighted ? " · inclui séries sem RIR" : ""}
												{m?.jiu
													? ` · Jiu-Jitsu: ${m.jiu} sessão(ões) com fadiga relatada`
													: ""}
											</dd>
										</div>
									);
								})}
							</dl>
						</section>
					))}
				</div>
				<p>
					Últimos 7 dias. Músculo primário vale 1 série e secundário vale 0,5. O
					residual usa meia-vida de 24 horas ou redução linear em 48 horas.
				</p>
			</details>
			<details>
				<summary>Reconciliar com Garmin e Apple Saúde</summary>
				<label>
					Arquivo export.xml do Apple Saúde (até 512 MiB)
					<input
						type="file"
						accept=".xml,text/xml,application/xml"
						disabled={busy || loading}
						onChange={async (e) => {
							const file = e.target.files?.[0];
							e.target.value = "";
							if (!file) return;
							setLoading(true);
							try {
								const all = await appleWorkouts(file);
								const known = new Set(extras.imports.map(importKey));
								const fresh = all
									.filter((i) => !known.has(importKey(i)))
									.slice(0, 50);
								if (
									fresh.length &&
									!(await change(
										fresh.map((value) => ({ category: "import", value })),
									))
								) {
									setImportStatus(
										"Importação interrompida. Recarregue os dados e tente novamente.",
									);
									return;
								}
								setImportStatus(
									fresh.length
										? `${fresh.length} atividades importadas. Arquivos com mais atividades podem ser selecionados novamente.`
										: "Nenhuma atividade nova encontrada.",
								);
							} catch {
								setImportStatus(
									"Não foi possível ler as atividades deste XML. Confira o formato e o limite do arquivo.",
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
					onClick={() => setShowLinked((v) => !v)}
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
				{extras.imports
					.filter((item) => showLinked || !extras.links[importKey(item)])
					.slice(0, 60)
					.map((item) => {
						const key = importKey(item),
							linked = extras.links[key];
						const sorted = records
							.filter((s) => !item.kind || item.kind === s.kind)
							.map((s) => ({
								s,
								match: matches(
									item,
									s,
									localDay(new Date(s.startedAt), timezone),
								),
							}))
							.sort((a, b) => Number(b.match) - Number(a.match));
						return (
							<article className="training-import" key={key}>
								<h3>
									{item.label} · {item.day} · {(item.seconds / 60).toFixed(1)}{" "}
									min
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
												{sorted.slice(0, 100).map(({ s, match }) => (
													<option key={s.id} value={s.id}>
														{match ? "Sugestão · " : ""}
														{new Date(s.startedAt).toLocaleString("pt-BR")} ·{" "}
														{s.kind === "strength" ? "Musculação" : "Jiu-Jitsu"}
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
