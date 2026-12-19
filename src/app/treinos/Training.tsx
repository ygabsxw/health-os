"use client";

import { useEffect, useRef, useState } from "react";
import { defaultMuscle } from "@/engines/muscle";
import { muscles, relativeVolumes } from "@/engines/training";
import type { Draft } from "@/validation/training";
import { totals, type Workout, workout } from "@/validation/workouts";
import { Icon } from "../dashboard/ui";
import { RestTimer } from "./RestTimer";
import { Exercise, ExerciseNames, Progress, Summary } from "./Strength";
import { TrainingHistory } from "./TrainingHistory";
import { useTraining } from "./useTraining";

function number(fields: FormData, key: string) {
	const value = fields.get(key);
	return typeof value === "string" && value.trim() ? Number(value) : undefined;
}
function optional(fields: FormData, key: string) {
	const value = fields.get(key);
	return typeof value === "string" && value.trim() ? value : undefined;
}
function localTime(at: string) {
	const date = new Date(at);
	return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
		.toISOString()
		.slice(0, 16);
}
const sections = [
	["workout-form", "Registrar", "lift"],
	["musculos", "Mapa muscular", "pulse"],
	["calendario", "Calendário", "calendar"],
	["historico", "Histórico", "trend"],
	["vinculos", "Vincular fontes", "sync"],
] as const;
export type TrainingSection = (typeof sections)[number][0];
export function Training({ timezone }: { timezone: string }) {
	const {
		library,
		setLibrary,
		setTemporary,
		busy,
		setBusy,
		message,
		setMessage,
		persist,
		extras,
		records,
		change,
	} = useTraining();
	const [section, setSection] = useState<TrainingSection>("workout-form");
	useEffect(() => {
		function syncTab() {
			const key = location.hash.slice(1);
			setSection(
				key === "muscle-lab"
					? "musculos"
					: (sections.find(([value]) => value === key)?.[0] ?? "workout-form"),
			);
			if (key === "muscle-lab")
				requestAnimationFrame(() =>
					document.getElementById(key)?.scrollIntoView(),
				);
		}
		syncTab();
		window.addEventListener("hashchange", syncTab);
		return () => window.removeEventListener("hashchange", syncTab);
	}, []);
	function openTab(key: TrainingSection) {
		setSection(key);
		window.history.replaceState(window.history.state, "", `#${key}`);
	}
	const [kind, setKind] = useState<Workout["kind"]>("strength");
	const [rows, setRows] = useState(1);
	const [seed, setSeed] = useState<Workout | null>(null);
	const [formKey, setFormKey] = useState(0);
	const [editing, setEditing] = useState(false);
	const [completed, complete] = useState<Workout>();
	const [clock, tick] = useState<{
		start: number;
		running: number;
		elapsed: number;
	}>();
	const [seconds, count] = useState(0);
	const [draft, restore] = useState<Draft>();
	const formRef = useRef<HTMLFormElement>(null);
	useEffect(() => {
		if (!clock) return;
		const update = () =>
			count(
				Math.floor(
					(clock.elapsed + (clock.running ? Date.now() - clock.running : 0)) /
						1000,
				),
			);
		update();
		const timer = setInterval(update, 1000);
		return () => clearInterval(timer);
	}, [clock]);
	useEffect(() => {
		if (!draft || !formRef.current) return;
		const form = formRef.current;
		for (const [key, value] of draft.fields) {
			if (key === "regions") {
				for (const box of form.querySelectorAll<HTMLInputElement>(
					'input[name="regions"]',
				))
					if (box.value === value) box.checked = true;
				continue;
			}
			const element = form.elements.namedItem(key);
			if (element instanceof HTMLInputElement && element.type === "checkbox")
				element.checked = true;
			else if (
				element instanceof HTMLInputElement ||
				element instanceof HTMLSelectElement ||
				element instanceof HTMLTextAreaElement
			)
				element.value = value;
		}
		restore(undefined);
	}, [draft]);
	function saveDraft() {
		if (!formRef.current) return;
		const fields = Array.from(
			new FormData(formRef.current),
			([name, value]): [string, string] => [name, String(value)],
		);
		void change([
			{
				category: "draft",
				key: "current",
				value: {
					data: {
						kind,
						rows,
						fields,
						started: clock?.start,
						active: clock ? seconds * 1000 : undefined,
					},
				},
			},
		]);
	}
	function startClock() {
		const form = formRef.current;
		if (!form) return;
		const now = Date.now();
		form
			.querySelector<HTMLInputElement>("[name=start]")
			?.setAttribute("readonly", "");
		const start = form.querySelector<HTMLInputElement>("[name=start]");
		if (start) start.value = localTime(new Date(now).toISOString());
		tick({ start: now, running: now, elapsed: 0 });
	}
	function profile(action: "load" | "save") {
		const form = formRef.current;
		if (!form) return;
		const fields = new FormData(form);
		const profileKey = `${String(fields.get("gear"))}-${String(fields.get("practice"))}`;
		const settings = extras.settings ?? defaultMuscle;
		const boxes = Array.from(
			form.querySelectorAll<HTMLInputElement>('input[name="regions"]'),
		);
		if (action === "load") {
			const saved = settings.profiles?.[profileKey];
			if (!saved) {
				setMessage("Nenhum perfil salvo para esta combinação.");
				return;
			}
			for (const box of boxes) box.checked = saved.some((k) => k === box.value);
		} else {
			const selected = Object.keys(muscles).filter((k) =>
				fields.getAll("regions").includes(k),
			) as (keyof typeof muscles)[];
			void change([
				{
					category: "settings",
					key: "muscles-v1",
					value: {
						...settings,
						profiles: { ...settings.profiles, [profileKey]: selected },
					},
				},
			]);
		}
	}
	const expected = useRef("");
	const retry = useRef<{ id: string; signature: string } | null>(null);
	function reuse(value: Workout, edit = false) {
		tick(undefined);
		setSeed(value);
		setEditing(edit);
		expected.current = edit ? (library.originals[value.id] ?? "") : "";
		setKind(value.kind);
		setRows(
			value.kind === "strength" ? value.sets.length : value.rounds.length,
		);
		setFormKey((key) => key + 1);
		openTab("workout-form");
		requestAnimationFrame(() => formRef.current?.scrollIntoView());
	}
	function reset() {
		tick(undefined);
		setSeed(null);
		setEditing(false);
		setRows(kind === "strength" ? 1 : 0);
		setFormKey((key) => key + 1);
	}
	async function submit(form: HTMLFormElement) {
		const fields = new FormData(form);
		const start = new Date(String(fields.get("start")));
		const minutes = clock
			? Math.floor((Date.now() - clock.start) / 60000)
			: number(fields, "minutes");
		if (clock && !minutes) {
			setMessage("Complete ao menos um minuto de treino.");
			return;
		}
		const common = {
			id: editing && seed ? seed.id : crypto.randomUUID(),
			startedAt: clock
				? new Date(clock.start).toISOString()
				: editing && seed && fields.get("start") === localTime(seed.startedAt)
					? seed.startedAt
					: Number.isFinite(start.getTime())
						? start.toISOString()
						: "",
			minutes,
			rpe: number(fields, "rpe"),
			notes: optional(fields, "notes"),
			activeSeconds: clock
				? Math.min((minutes ?? 0) * 60, seconds)
				: editing
					? seed?.activeSeconds
					: undefined,
		};
		const candidate =
			kind === "strength"
				? {
						...common,
						kind,
						sets: Array.from({ length: rows }, (_, i) => ({
							exercise: fields.get(`exercise-${i}`),
							reps: number(fields, `reps-${i}`),
							kg: number(fields, `kg-${i}`),
							rir: number(fields, `rir-${i}`),
							warmup: fields.has(`warmup-${i}`),
							muscle: optional(fields, `muscle-${i}`),
							secondary: optional(fields, `secondary-${i}`),
							coefficient: number(fields, `coefficient-${i}`),
							secondaryCoefficient: number(fields, `secondaryCoefficient-${i}`),
							stabilizer: optional(fields, `stabilizer-${i}`),
							side: optional(fields, `side-${i}`),
							rest: number(fields, `pause-${i}`),
							rpe: number(fields, `effort-${i}`),
						})),
					}
				: {
						...common,
						kind,
						gear: fields.get("gear"),
						practice: fields.get("practice"),
						regions: fields.getAll("regions"),
						sensor: optional(fields, "sensor"),
						signal: optional(fields, "signal"),
						roundOffset: number(fields, "offset"),
						rounds: Array.from({ length: rows }, (_, i) => ({
							seconds: number(fields, `round-${i}`),
							rest: number(fields, `rest-${i}`),
						})),
					};
		const parsed = workout.safeParse(candidate);
		if (
			!parsed.success ||
			start.getTime() + parsed.data.minutes * 60000 > Date.now()
		) {
			setMessage(
				"Confira os campos, o fim do treino e a duração total dos rounds e pausas.",
			);
			return;
		}
		if (editing) {
			if (
				await change([
					{
						category: "edit",
						value: parsed.data,
						previous: expected.current,
					},
				])
			)
				reset();
			return;
		}
		const signature = JSON.stringify({ ...parsed.data, id: null });
		const entry = {
			...parsed.data,
			id:
				retry.current?.signature === signature
					? retry.current.id
					: parsed.data.id,
		};
		retry.current = { signature, id: entry.id };
		setBusy(true);
		setMessage("");
		try {
			if (persist) {
				const res = await fetch("/api/workouts", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(entry),
				});
				if (res.status === 401) {
					window.location.replace("/");
					return;
				}
				if (!res.ok) throw Error();
				setLibrary((current) => ({
					...current,
					items: [
						entry,
						...current.items.filter((item) => item.id !== entry.id),
					],
				}));
			} else setTemporary((current) => [entry, ...current]);
			reset();
			complete(entry);
			retry.current = null;
			setMessage(persist ? "Treino salvo." : "Treino registrado nesta aba.");
		} catch {
			setMessage(
				"O salvamento não foi confirmado. Tente novamente com os mesmos dados.",
			);
		} finally {
			setBusy(false);
		}
	}
	return (
		<>
			<p>
				{persist
					? "Registre sessões e acompanhe sua evolução."
					: library.canSave
						? "A migração 004 habilita o histórico. Nesta tela, os registros ficam na memória da aba."
						: "Os novos registros ficam na memória desta aba até sair ou recarregar."}
			</p>
			<nav className="toggle" aria-label="Seções de treino">
				{sections.map(([key, label, icon]) => (
					<button
						key={key}
						type="button"
						aria-pressed={section === key}
						onClick={() => openTab(key)}
					>
						<Icon name={icon} size={16} />
						{label}
					</button>
				))}
			</nav>
			{!extras.planning && persist && (
				<p>
					Planejamento, rascunhos e parâmetros ficam nesta aba até a migração
					012.
				</p>
			)}
			<div hidden={section !== "workout-form"}>
				<RestTimer />
			</div>
			<ExerciseNames records={records} />
			<form
				hidden={section !== "workout-form"}
				id="workout-form"
				ref={formRef}
				key={formKey}
				onSubmit={(e) => {
					e.preventDefault();
					if (!busy) void submit(e.currentTarget);
				}}
			>
				<fieldset disabled={busy}>
					<legend>{editing ? "Editar sessão" : "Nova sessão"}</legend>
					{!editing && (
						<div className="actions">
							{clock ? (
								<>
									<b>
										{Math.floor(seconds / 60)} min {seconds % 60} s ativos
									</b>
									<button
										type="button"
										onClick={() =>
											tick({
												...clock,
												running: clock.running ? 0 : Date.now(),
												elapsed:
													clock.elapsed +
													(clock.running ? Date.now() - clock.running : 0),
											})
										}
									>
										{clock.running ? "Pausar" : "Continuar"}
									</button>
									<button type="button" onClick={() => tick(undefined)}>
										Parar cronômetro
									</button>
								</>
							) : (
								<button type="button" onClick={startClock}>
									Iniciar agora
								</button>
							)}
							<button type="button" onClick={saveDraft}>
								Guardar rascunho
							</button>
							{extras.draft && (
								<>
									<button
										type="button"
										onClick={() => {
											const d = extras.draft;
											if (!d) return;
											setKind(d.kind);
											setRows(d.rows);
											setSeed(null);
											setFormKey((k) => k + 1);
											restore(d);
											tick(
												d.started
													? {
															start: d.started,
															running: 0,
															elapsed: d.active ?? 0,
														}
													: undefined,
											);
										}}
									>
										Restaurar rascunho
									</button>
									<button
										type="button"
										onClick={() =>
											change([
												{
													category: "draft",
													key: "current",
													value: { data: null },
												},
											])
										}
									>
										Arquivar rascunho
									</button>
								</>
							)}
						</div>
					)}
					<div className="controls">
						<label>
							Modalidade
							<select
								value={kind}
								disabled={editing || !!clock}
								onChange={(e) => {
									const next =
										e.target.value === "strength" ? "strength" : "jiu";
									setKind(next);
									setSeed(null);
									setFormKey((key) => key + 1);
									setRows(next === "strength" ? 1 : 0);
								}}
							>
								<option value="strength">Musculação</option>
								<option value="jiu">Jiu-Jitsu</option>
							</select>
						</label>
						<label>
							Início no horário deste dispositivo
							<input
								name="start"
								readOnly={!!clock}
								type="datetime-local"
								defaultValue={
									editing && seed ? localTime(seed.startedAt) : undefined
								}
								required
							/>
						</label>
						<label>
							Duração em minutos
							<input
								name="minutes"
								disabled={!!clock}
								defaultValue={seed?.minutes}
								placeholder={clock ? "Automática" : undefined}
								type="number"
								min="1"
								max="720"
								required
							/>
						</label>
						<label>
							Esforço percebido (0–10)
							<input
								name="rpe"
								defaultValue={seed?.rpe}
								type="number"
								min="0"
								max="10"
								step=".5"
							/>
						</label>
						{kind === "jiu" && (
							<>
								<label>
									Modalidade de luta
									<select
										name="gear"
										defaultValue={seed?.kind === "jiu" ? seed.gear : undefined}
									>
										<option value="gi">Gi</option>
										<option value="nogi">No-Gi</option>
									</select>
								</label>
								<label>
									Tipo de sessão
									<select
										name="practice"
										defaultValue={
											seed?.kind === "jiu" ? seed.practice : undefined
										}
									>
										<option value="technique">Técnica</option>
										<option value="sparring">Rolas</option>
										<option value="competition">Competição</option>
										<option value="drills">Drills</option>
										<option value="mixed">Misto</option>
									</select>
								</label>
							</>
						)}
					</div>
					{kind === "jiu" && (
						<fieldset>
							<legend>Regiões com fadiga relatada</legend>
							<div className="actions">
								<button type="button" onClick={() => profile("load")}>
									Aplicar perfil de Gi e tipo de sessão
								</button>
								<button type="button" onClick={() => profile("save")}>
									Salvar regiões como perfil
								</button>
							</div>
							<p>
								Confirme as regiões após cada sessão. A posição da CIRQA e a
								qualidade do sinal são opcionais.
							</p>
							<label>
								Início do primeiro round (s desde o início)
								<input
									type="number"
									min="0"
									max="43200"
									name="offset"
									defaultValue={
										seed?.kind === "jiu" ? seed.roundOffset : undefined
									}
								/>
							</label>
							<div className="region-select">
								{Object.entries(muscles).map(([key, label]) => (
									<label key={key}>
										<input
											className="warmup"
											name="regions"
											type="checkbox"
											value={key}
											defaultChecked={
												seed?.kind === "jiu" &&
												seed.regions?.some((region) => region === key)
											}
										/>{" "}
										{label}
									</label>
								))}
							</div>
							<div className="controls">
								<datalist id="sensors">
									<option value="Garmin CIRQA · bíceps">CIRQA</option>
								</datalist>
								<label>
									Posição do sensor
									<input
										name="sensor"
										maxLength={60}
										list="sensors"
										placeholder="Ex. bíceps"
										defaultValue={
											seed?.kind === "jiu" ? seed.sensor : undefined
										}
									/>
								</label>
								<label>
									Qualidade do sinal
									<select
										name="signal"
										defaultValue={seed?.kind === "jiu" ? seed.signal : ""}
									>
										<option value="">Sem avaliação</option>
										<option value="good">Boa</option>
										<option value="partial">Parcial</option>
										<option value="poor">Ruim</option>
									</select>
								</label>
							</div>
						</fieldset>
					)}
					{Array.from({ length: rows }, (_, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: The form adds and removes rows only at the end.
						<fieldset key={`${kind}-${i}`}>
							<legend>
								{kind === "strength" ? `Série ${i + 1}` : `Round ${i + 1}`}
							</legend>
							<div className="controls">
								{kind === "strength" ? (
									<>
										<Exercise
											index={i}
											records={records}
											initial={
												seed?.kind === "strength"
													? seed.sets[i]?.exercise
													: undefined
											}
										/>
										<label>
											Repetições
											<input
												name={`reps-${i}`}
												defaultValue={
													seed?.kind === "strength"
														? seed.sets[i]?.reps
														: undefined
												}
												type="number"
												min="1"
												max="200"
												required
											/>
										</label>
										<label>
											Carga (kg)
											<input
												name={`kg-${i}`}
												defaultValue={
													seed?.kind === "strength"
														? seed.sets[i]?.kg
														: undefined
												}
												type="number"
												min="0"
												max="1500"
												step=".01"
												required
											/>
										</label>
										<label>
											Repetições em reserva
											<input
												name={`rir-${i}`}
												defaultValue={
													seed?.kind === "strength"
														? seed.sets[i]?.rir
														: undefined
												}
												type="number"
												min="0"
												max="10"
											/>
										</label>
										{(["muscle", "secondary", "stabilizer"] as const).map(
											(key) => (
												<label key={key}>
													{key === "muscle"
														? "Músculo primário"
														: key === "secondary"
															? "Músculo secundário"
															: "Estabilizador (sem carga)"}
													<select
														name={`${key}-${i}`}
														defaultValue={
															seed?.kind === "strength"
																? seed.sets[i]?.[key]
																: undefined
														}
													>
														<option value="">Sem indicação</option>
														{Object.entries(muscles).map(([value, label]) => (
															<option key={value} value={value}>
																{label}
															</option>
														))}
													</select>
												</label>
											),
										)}
										<details>
											<summary>Distribuição de carga</summary>
											{(["coefficient", "secondaryCoefficient"] as const).map(
												(k) => (
													<label key={k}>
														{k === "coefficient"
															? "Peso primário"
															: "Peso secundário"}
														<input
															type="number"
															name={`${k}-${i}`}
															step=".05"
															min={0}
															max={1}
															defaultValue={
																seed?.kind === "strength"
																	? seed.sets[i]?.[k]
																	: undefined
															}
															placeholder={k === "coefficient" ? "1" : "0,5"}
														/>
													</label>
												),
											)}
											<p>
												Coeficientes de séries equivalentes. Não medem ativação
												muscular.
											</p>
										</details>
										<label>
											Lado
											<select
												name={`side-${i}`}
												defaultValue={
													seed?.kind === "strength"
														? seed.sets[i]?.side
														: undefined
												}
											>
												<option value="">Sem indicação</option>
												<option value="both">Ambos</option>
												<option value="left">Esquerdo</option>
												<option value="right">Direito</option>
											</select>
										</label>
										<label>
											Descanso (s)
											<input
												name={`pause-${i}`}
												type="number"
												min="0"
												max="1800"
												defaultValue={
													seed?.kind === "strength"
														? seed.sets[i]?.rest
														: undefined
												}
											/>
										</label>
										<label>
											RPE da série
											<input
												name={`effort-${i}`}
												type="number"
												min="0"
												max="10"
												step=".5"
												defaultValue={
													seed?.kind === "strength"
														? seed.sets[i]?.rpe
														: undefined
												}
											/>
										</label>
										<label>
											Aquecimento{" "}
											<input
												name={`warmup-${i}`}
												defaultChecked={
													seed?.kind === "strength"
														? seed.sets[i]?.warmup
														: undefined
												}
												type="checkbox"
												className="warmup"
											/>
										</label>
									</>
								) : (
									<>
										<label>
											Duração (s)
											<input
												name={`round-${i}`}
												defaultValue={
													seed?.kind === "jiu"
														? seed.rounds[i]?.seconds
														: undefined
												}
												type="number"
												min="1"
												max="1800"
												required
											/>
										</label>
										<label>
											Pausa após o round (s)
											<input
												name={`rest-${i}`}
												defaultValue={
													seed?.kind === "jiu"
														? seed.rounds[i]?.rest
														: undefined
												}
												type="number"
												min="0"
												max="1800"
											/>
										</label>
									</>
								)}
							</div>
						</fieldset>
					))}
					<div className="actions">
						<button
							type="button"
							disabled={rows >= (kind === "strength" ? 100 : 50)}
							onClick={() => setRows((n) => n + 1)}
						>
							{kind === "strength" ? "Adicionar série" : "Adicionar round"}
						</button>
						{rows > (kind === "strength" ? 1 : 0) && (
							<button type="button" onClick={() => setRows((n) => n - 1)}>
								Remover última linha
							</button>
						)}
					</div>
					<label>
						Observações
						<textarea
							name="notes"
							maxLength={600}
							defaultValue={editing ? seed?.notes : undefined}
						/>
					</label>
					{editing && (
						<button type="button" onClick={reset}>
							Cancelar edição
						</button>
					)}
					<button className="primary" type="submit">
						{busy
							? "Aguarde…"
							: clock
								? "Concluir treino"
								: persist
									? "Salvar treino"
									: "Registrar nesta aba"}
					</button>
				</fieldset>
			</form>
			<p role="status">{message}</p>
			{section === "workout-form" && completed && (
				<Summary
					entry={records.find((w) => w.id === completed.id) ?? completed}
					records={records}
					extras={extras}
					timezone={timezone}
				/>
			)}
			{section === "historico" && <Progress records={records} />}
			<TrainingHistory
				section={section}
				records={records}
				extras={extras}
				change={change}
				busy={busy}
				reuse={reuse}
				timezone={timezone}
			/>
			{section === "vinculos" &&
				extras.imports.some((item) => item.source === "garmin") && (
					<section>
						<h2>Atividades sincronizadas da Garmin</h2>
						<ul>
							{extras.imports
								.filter((item) => item.source === "garmin")
								.slice(0, 60)
								.map((item) => {
									const key = `${item.source}:${item.key}`;
									const linked = extras.links[key];
									const parts = [
										item.day,
										`${(item.seconds / 60).toFixed(1)} min`,
									];
									if (item.avgHr !== undefined)
										parts.push(`FC média ${Math.round(item.avgHr)} bpm`);
									if (item.distanceM !== undefined && item.distanceM > 0)
										parts.push(`${(item.distanceM / 1000).toFixed(2)} km`);
									if (linked) parts.push("Vinculada");
									return (
										<li key={key}>
											<strong>{item.label}</strong> · {parts.join(" · ")}
										</li>
									);
								})}
						</ul>
						<p>
							Para vincular uma atividade Garmin a uma sessão manual, abra
							Reconciliar com Garmin e Apple Saúde acima.
						</p>
					</section>
				)}
			<section hidden={section !== "historico"}>
				<h2 id="historico">Sessões recentes</h2>
				{!records.length && <p>Nenhum treino registrado.</p>}
				{records.slice(0, 50).map((item) => {
					const load = totals(item);
					return (
						<details key={item.id}>
							<summary>
								{item.kind === "strength"
									? "Musculação"
									: `Jiu-Jitsu · ${item.gear === "gi" ? "Gi" : "No-Gi"}`}{" "}
								· {new Date(item.startedAt).toLocaleString("pt-BR")} ·{" "}
								{item.minutes} min
							</summary>
							<div className="actions">
								<button
									type="button"
									disabled={busy}
									onClick={() => reuse(item, true)}
								>
									Editar sessão
								</button>
							</div>
							{Object.values(extras.links).some((id) => id === item.id) && (
								<p>Atividade importada vinculada.</p>
							)}
							{item.notes && <p>{item.notes}</p>}
							{item.activeSeconds !== undefined && (
								<p>
									Tempo ativo {item.activeSeconds} s · pausas e arredondamento{" "}
									{item.minutes * 60 - item.activeSeconds} s
								</p>
							)}
							{item.kind === "jiu" && (
								<p>
									{
										{
											technique: "Técnica",
											sparring: "Rolas",
											competition: "Competição",
											drills: "Drills",
											mixed: "Misto",
										}[item.practice]
									}{" "}
									· {item.sensor || "Sensor não informado"} · Sinal{" "}
									{item.signal
										? { good: "bom", partial: "parcial", poor: "ruim" }[
												item.signal
											]
										: "sem avaliação"}{" "}
									· Fadiga{" "}
									{item.regions?.map((k) => muscles[k]).join(", ") ||
										"sem relato"}
								</p>
							)}
							{load.volume !== null && (
								<p>
									Volume de trabalho {load.volume.toLocaleString("pt-BR")} kg ×
									reps
								</p>
							)}
							{item.kind === "strength" && (
								<details>
									<summary>Volume por exercício</summary>
									<p>
										Referência de 100% corresponde ao maior volume em uma sessão
										anterior do mesmo exercício.
									</p>
									<ul>
										{relativeVolumes(item, records).map(
											({ exercise, volume, ratio }) => (
												<li key={exercise}>
													{exercise} · {volume.toLocaleString("pt-BR")} kg ×
													reps ·{" "}
													{ratio === null
														? "Sem referência"
														: ratio.toLocaleString("pt-BR", {
																style: "percent",
																maximumFractionDigits: 0,
															})}
												</li>
											),
										)}
									</ul>
								</details>
							)}
							{load.srpe !== null && (
								<p>sRPE {load.srpe.toLocaleString("pt-BR")} UA</p>
							)}
							{item.kind === "strength" ? (
								<ul>
									{item.sets.map((set, i) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: Saved series are immutable and ordered.
										<li key={`set-${i + 1}-${set.exercise}`}>
											{set.exercise} · {set.reps} × {set.kg} kg
											{set.warmup ? " · aquecimento" : ""}
											{set.rir !== undefined ? ` · RIR ${set.rir}` : ""}
										</li>
									))}
								</ul>
							) : (
								<ul>
									{item.rounds.map((r, i) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: Saved rounds are immutable and ordered.
										<li key={`round-${i + 1}-${r.seconds}`}>
											Round {i + 1} · {r.seconds} s
											{r.rest !== undefined ? ` · pausa ${r.rest} s` : ""}
										</li>
									))}
								</ul>
							)}
						</details>
					);
				})}
			</section>
		</>
	);
}
