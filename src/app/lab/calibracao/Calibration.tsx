"use client";

import { useState } from "react";
import {
	energyVersion,
	evaluateEnergy,
	predictEnergy,
} from "@/engines/calibration";
import {
	emptyWorkspace,
	energyObservation,
	measurement,
	type Workspace,
} from "@/validation/calibration";
import type { InsightsReport } from "@/validation/insights";
import { fingerprint, seal, unseal } from "./archive";
import { Experiments } from "./Experiments";

const fmt = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const types = {
	weight: "Peso",
	waist: "Cintura",
	bodyFat: "Gordura corporal",
	lab: "Exame",
};
const units = { weight: "kg", waist: "cm", bodyFat: "%", lab: "" };
function number(value: FormDataEntryValue | null) {
	return typeof value === "string" && value.trim() ? Number(value) : null;
}

export function Calibration({ today }: { today: string }) {
	const [data, setData] = useState<Workspace>(emptyWorkspace);
	const [tab, setTab] = useState<
		"energy" | "experiment" | "measurements" | "archive"
	>("energy");
	const [status, setStatus] = useState("");
	const [busy, setBusy] = useState(false);
	const [kind, setKind] = useState<keyof typeof types>("weight");
	const [sleep, setSleep] = useState("");
	const [password, setPassword] = useState("");
	const [file, setFile] = useState<File | null>(null);
	const [editing, setEditing] = useState<string | null>(null);
	const evaluation = evaluateEnergy(data.observations, today);
	const measurements = [...data.measurements].sort((a, b) =>
		b.day.localeCompare(a.day),
	);
	const edit = measurements.find((item) => item.id === editing);
	const canApprove =
		evaluation.model !== null &&
		evaluation.model.validationMae < evaluation.model.baselineMae;

	async function importAccount() {
		setBusy(true);
		try {
			const result = await fetch("/api/insights?days=30", {
				cache: "no-store",
			});
			if (result.status === 401) {
				window.location.replace("/");
				return;
			}
			if (!result.ok) throw Error();
			const { entries } = (await result.json()) as InsightsReport;
			const imported = entries.flatMap((day) => {
				const value = energyObservation.safeParse({
					day: day.day,
					sleep: day.sleepMinutes,
					energy: day.energy,
				});
				return value.success &&
					(value.data.sleep !== null || value.data.energy !== null)
					? [value.data]
					: [];
			});
			if (!imported.length) {
				setStatus(
					"A conta ainda não tem registros de sono ou energia nesses 60 dias.",
				);
				return;
			}
			setData((previous) => {
				const values = new Map(imported.map((item) => [item.day, item]));
				for (const item of previous.observations) values.set(item.day, item);
				return {
					...previous,
					observations: [...values.values()]
						.sort((a, b) => a.day.localeCompare(b.day))
						.slice(-180),
				};
			});
			setStatus(
				"Sono e energia da conta carregados. Os registros já preenchidos nesta sessão foram preservados.",
			);
		} catch {
			setStatus("Não foi possível carregar os registros da conta.");
		} finally {
			setBusy(false);
		}
	}
	async function approve() {
		if (!evaluation.model || !canApprove) return;
		setBusy(true);
		try {
			const id = await fingerprint({
				algorithm: energyVersion,
				cutoff: evaluation.cutoff,
				pairs: evaluation.pairs,
			});
			const approved: NonNullable<Workspace["approval"]> = {
				algorithm: energyVersion,
				fingerprint: id,
				cutoff: evaluation.cutoff,
				at: today,
				...evaluation.model,
			};
			setData((previous) => ({ ...previous, approval: approved }));
			setStatus("Modelo aprovado para consulta neste laboratório.");
		} catch {
			setStatus("Não foi possível registrar a aprovação.");
		} finally {
			setBusy(false);
		}
	}
	async function transfer(load: boolean) {
		setBusy(true);
		try {
			if (load && file) {
				setData(await unseal(file, password));
				setFile(null);
				setEditing(null);
				setStatus("Arquivo aberto nesta sessão.");
			} else {
				const url = URL.createObjectURL(await seal(data, password));
				const link = document.createElement("a");
				link.href = url;
				link.download = "health-os-calibracao.enc";
				link.click();
				window.setTimeout(() => URL.revokeObjectURL(url), 1000);
				setStatus("Arquivo criptografado gerado.");
			}
			setPassword("");
		} catch {
			setStatus(
				"Confira a senha e o formato. A senha precisa ter ao menos 12 caracteres.",
			);
		} finally {
			setBusy(false);
		}
	}

	return (
		<fieldset disabled={busy}>
			<nav className="toggle" aria-label="Seções de calibração">
				{(
					[
						["energy", "Energia"],
						["experiment", "Experimento A/B"],
						["measurements", "Medidas e exames"],
						["archive", "Arquivo privado"],
					] as const
				).map(([key, label]) => (
					<button
						key={key}
						type="button"
						aria-pressed={tab === key}
						onClick={() => setTab(key)}
					>
						{label}
					</button>
				))}
			</nav>
			<p>
				Dados desta sessão ficam na memória. Use Arquivo privado para guardar e
				continuar depois.
			</p>
			<p role="status">{status}</p>
			{tab === "energy" && (
				<section>
					<h2>Estimativa de energia percebida</h2>
					<p>
						O modelo usa o sono de um dia para estimar a energia relatada no
						check-in do dia seguinte, na escala de 0 a 10.
					</p>
					<div className="actions">
						<button type="button" onClick={() => void importAccount()}>
							Carregar até 60 dias da conta
						</button>
					</div>
					<details>
						<summary>Registrar ou corrigir uma observação</summary>
						<form
							onSubmit={(e) => {
								e.preventDefault();
								const form = new FormData(e.currentTarget);
								const entry = energyObservation.safeParse({
									day: form.get("day"),
									sleep: number(form.get("sleep")),
									energy: number(form.get("energy")),
								});
								if (
									!entry.success ||
									entry.data.day >= today ||
									(entry.data.sleep === null && entry.data.energy === null)
								) {
									setStatus(
										"Escolha um dia encerrado e preencha pelo menos um valor.",
									);
									return;
								}
								setData((previous) => ({
									...previous,
									observations: [
										...previous.observations.filter(
											(item) => item.day !== entry.data.day,
										),
										entry.data,
									]
										.sort((a, b) => a.day.localeCompare(b.day))
										.slice(-180),
								}));
								setStatus("Observação registrada nesta sessão.");
							}}
						>
							<div className="controls">
								<label>
									Dia
									<input name="day" type="date" required />
								</label>
								<label>
									Sono (minutos)
									<input
										name="sleep"
										type="number"
										min="0"
										max="1440"
										step="any"
									/>
								</label>
								<label>
									Energia relatada (0–10)
									<input
										name="energy"
										type="number"
										min="0"
										max="10"
										step="any"
									/>
								</label>
							</div>
							<button className="primary" type="submit">
								Registrar observação
							</button>
						</form>
					</details>
					<div className="tile">
						<h3>Avaliação temporal</h3>
						<p>
							{evaluation.fitCount} pares no ajuste ·{" "}
							{evaluation.validationCount} nos últimos 30 dias encerrados. A
							avaliação começa em {evaluation.cutoff}.
						</p>
						{evaluation.model ? (
							<p>
								Erro absoluto médio · Modelo{" "}
								{fmt.format(evaluation.model.validationMae)} · Média histórica{" "}
								{fmt.format(evaluation.model.baselineMae)} pontos.
							</p>
						) : (
							<p>
								São necessários 20 pares de ajuste, 10 de avaliação e variação
								na duração do sono no ajuste.
							</p>
						)}
						<div className="actions">
							<button
								type="button"
								disabled={!canApprove}
								onClick={() => void approve()}
							>
								Aprovar versão para o laboratório
							</button>
						</div>
						{evaluation.model && !canApprove && (
							<p>
								O erro no período de avaliação precisa ser menor que o da média
								histórica para habilitar a aprovação.
							</p>
						)}
					</div>
					{data.approval && (
						<section>
							<h3>Versão aprovada</h3>
							<p>
								{data.approval.algorithm} ·{" "}
								{data.approval.fingerprint.slice(0, 12)} · aprovada em{" "}
								{data.approval.at}
							</p>
							<div className="controls">
								<label>
									Sono observado (minutos)
									<input
										value={sleep}
										type="number"
										min="0"
										max="1440"
										onChange={(e) => setSleep(e.target.value)}
									/>
								</label>
							</div>
							<p>
								Intervalo de sono observado no ajuste:{" "}
								{fmt.format(data.approval.minSleep)} a{" "}
								{fmt.format(data.approval.maxSleep)} min.
							</p>

							{sleep.trim() &&
								Number(sleep) >= data.approval.minSleep &&
								Number(sleep) <= data.approval.maxSleep && (
									<p>
										Estimativa de energia percebida{" "}
										{fmt.format(predictEnergy(Number(sleep), data.approval))} /
										10.
									</p>
								)}
						</section>
					)}
				</section>
			)}
			{tab === "experiment" && (
				<Experiments
					experiment={data.experiment}
					today={today}
					update={(experiment) =>
						setData((previous) => ({ ...previous, experiment }))
					}
				/>
			)}
			{tab === "measurements" && (
				<section>
					<h2>Medidas e exames</h2>
					<form
						key={editing ?? "new"}
						onSubmit={(e) => {
							e.preventDefault();
							const fields = new FormData(e.currentTarget);
							const item = measurement.safeParse({
								id: editing ?? crypto.randomUUID(),
								kind,
								day: fields.get("day"),
								value: number(fields.get("value")),
								source: fields.get("source"),
								label: kind === "lab" ? fields.get("label") : types[kind],
								unit: kind === "lab" ? fields.get("unit") : units[kind],
							});
							if (
								!item.success ||
								item.data.day > today ||
								(data.measurements.length >= 500 && !editing)
							) {
								setStatus(
									"Confira data, fonte, unidade, valor e o limite de 500 registros.",
								);
								return;
							}
							setData((previous) => ({
								...previous,
								measurements: [
									...previous.measurements.filter(
										(other) => other.id !== item.data.id,
									),
									item.data,
								],
							}));
							setEditing(null);
							setStatus("Registro atualizado nesta sessão.");
						}}
					>
						<div className="controls">
							<label>
								Tipo
								<select
									value={kind}
									onChange={(e) =>
										setKind(e.target.value as keyof typeof types)
									}
								>
									{Object.entries(types).map(([key, label]) => (
										<option key={key} value={key}>
											{label}
										</option>
									))}
								</select>
							</label>
							<label>
								Data
								<input
									name="day"
									type="date"
									max={today}
									defaultValue={edit?.day ?? today}
									required
								/>
							</label>
							<label>
								Valor {kind !== "lab" ? `(${units[kind]})` : ""}
								<input
									name="value"
									type="number"
									min="0"
									step="any"
									required
									defaultValue={edit?.value}
								/>
							</label>
							<label>
								Fonte ou método
								<input
									name="source"
									maxLength={100}
									required
									defaultValue={edit?.source}
								/>
							</label>
							{kind === "lab" && (
								<>
									<label>
										Nome do exame
										<input
											name="label"
											maxLength={100}
											required
											defaultValue={edit?.label}
										/>
									</label>
									<label>
										Unidade do laudo
										<input
											name="unit"
											maxLength={30}
											required
											defaultValue={edit?.unit}
										/>
									</label>
								</>
							)}
						</div>
						<button className="primary" type="submit">
							{editing ? "Salvar correção" : "Registrar medida"}
						</button>
						{editing && (
							<div className="actions">
								<button type="button" onClick={() => setEditing(null)}>
									Cancelar edição
								</button>
							</div>
						)}
					</form>
					{measurements.map((item) => (
						<article className="nutrition-card" key={item.id}>
							<h3>
								{item.label} · {fmt.format(item.value)} {item.unit}
							</h3>
							<p>
								{item.day} · {item.source}
							</p>
							<div className="actions">
								<button
									type="button"
									onClick={() => {
										setEditing(item.id);
										setKind(item.kind);
									}}
								>
									Editar registro
								</button>
							</div>
						</article>
					))}
					<p>
						Os exames aparecem como valores informados, com a unidade e a fonte
						do laudo.
					</p>
				</section>
			)}
			{tab === "archive" && (
				<section>
					<h2>Salvar ou abrir um arquivo criptografado</h2>
					<div className="controls">
						<label>
							Senha do arquivo (mínimo 12 caracteres)
							<input
								type="password"
								autoComplete="off"
								value={password}
								onChange={(e) => setPassword(e.target.value)}
							/>
						</label>
						<label>
							Selecionar arquivo de calibração
							<input
								type="file"
								accept=".enc"
								onChange={(e) => setFile(e.target.files?.[0] ?? null)}
							/>
						</label>
					</div>
					<div className="actions">
						<button
							type="button"
							disabled={password.length < 12}
							onClick={() => void transfer(false)}
						>
							Baixar arquivo
						</button>
						<button
							type="button"
							disabled={!file || password.length < 12}
							onClick={() => void transfer(true)}
						>
							Abrir e substituir a sessão atual
						</button>
					</div>
				</section>
			)}
		</fieldset>
	);
}
