"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { defaultMuscle } from "@/engines/muscle";
import { muscles, relativeVolumes } from "@/engines/training";
import type { Draft } from "@/validation/training";
import { totals, type Workout, workout } from "@/validation/workouts";
import { Icon } from "../dashboard/ui";
import { useVisibleTab } from "../useVisibleTab";
import { RestTimer } from "./RestTimer";
import { Routines } from "./Routines";
import { SetEditor } from "./SetEditor";
import { ExerciseNames, Progress, Summary } from "./Strength";
import { number, optional, readSets } from "./setFields";
import { TrainingHistory } from "./TrainingHistory";
import { snapshot, useActiveDraft } from "./useActiveDraft";
import { useTraining } from "./useTraining";

function localTime(at: string) {
	const date = new Date(at);
	return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
		.toISOString()
		.slice(0, 16);
}
const sections = [
	["workout-form", "Registrar", "lift"],
	["fichas", "Fichas", "journal"],
	["musculos", "Mapa muscular", "pulse"],
	["calendario", "Calendário", "calendar"],
	["historico", "Histórico", "trend"],
	["vinculos", "Vincular fontes", "sync"],
] as const;
export type TrainingSection = (typeof sections)[number][0];
function WorkoutClockDisplay({
	clock,
}: {
	clock: { start: number; running: number; elapsed: number };
}) {
	const [secs, setSecs] = useState(() =>
		Math.floor(
			(clock.elapsed + (clock.running ? Date.now() - clock.running : 0)) / 1000,
		),
	);
	useEffect(() => {
		const update = () =>
			setSecs(
				Math.floor(
					(clock.elapsed + (clock.running ? Date.now() - clock.running : 0)) /
						1000,
				),
			);
		update();
		if (!clock.running) return;
		const timer = setInterval(update, 1000);
		return () => clearInterval(timer);
	}, [clock]);
	return (
		<b className="workoutTime">
			<small>Tempo ativo</small>
			{String(Math.floor(secs / 60)).padStart(2, "0")}:
			{String(secs % 60).padStart(2, "0")}
		</b>
	);
}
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
	useVisibleTab(section);
	useEffect(() => {
		function syncTab() {
			const key = location.hash.slice(1);
			setSection(
				key === "muscle-lab" || key === "muscle-detail"
					? "musculos"
					: (sections.find(([value]) => value === key)?.[0] ?? "workout-form"),
			);
			if (key === "muscle-lab")
				requestAnimationFrame(() => {
					const lab = document.getElementById(key);
					if (lab instanceof HTMLDetailsElement) {
						lab.open = true;
						lab.scrollIntoView();
					}
				});
		}
		syncTab();
		window.addEventListener("hashchange", syncTab);
		return () => window.removeEventListener("hashchange", syncTab);
	}, []);
	const openTab = useCallback((key: TrainingSection) => {
		setSection(key);
		requestAnimationFrame(() =>
			document
				.querySelector(".workspace nav.toggle [aria-pressed=true]")
				?.scrollIntoView({ block: "nearest", inline: "nearest" }),
		);
		window.history.replaceState(window.history.state, "", `#${key}`);
	}, []);
	const [kind, setKind] = useState<Workout["kind"]>("strength");
	const [rows, setRows] = useState(1);
	const [seed, setSeed] = useState<Workout | null>(null);
	const [formKey, setFormKey] = useState(0);
	const [guided, setGuided] = useState(false);
	const [editing, setEditing] = useState(false);
	const [completed, complete] = useState<Workout>();
	const [deletingId, setDeletingId] = useState<string | null>(null);
	const [clock, tick] = useState<{
		start: number;
		running: number;
		elapsed: number;
	}>();
	const [restEnd, setRestEnd] = useState(0);
	const [draft, restore] = useState<Draft>();
	const formRef = useRef<HTMLFormElement>(null);
	const auto = Boolean(persist && extras.extended && extras.planning);
	const saved = useCallback(
		(data: Draft | null) =>
			setLibrary((current) => ({ ...current, draft: data })),
		[setLibrary],
	);
	const progress = useActiveDraft(
		formRef,
		auto,
		kind,
		rows,
		clock,
		restEnd,
		saved,
	);
	const [ownsDraft, own] = useState(false);
	const [showOptions, options] = useState(false);
	const resume = useCallback(
		(d: Draft) => {
			const fields = new Map(d.fields);
			own(true);
			const until = Number(fields.get("restEnd"));
			setRestEnd(until > Date.now() ? until : 0);
			setGuided(fields.has("guided"));
			setKind(d.kind);
			setRows(d.rows);
			setSeed(null);
			setEditing(false);
			complete(undefined);
			setFormKey((k) => k + 1);
			restore(d);
			tick(
				d.started
					? {
							start: d.started,
							running: Number(fields.get("running")) || 0,
							elapsed: d.active ?? 0,
						}
					: undefined,
			);
			openTab("workout-form");
			requestAnimationFrame(() => formRef.current?.scrollIntoView());
		},
		[openTab],
	);
	useEffect(() => {
		if (!busy && location.hash === "#retomar" && extras.draft && !ownsDraft)
			resume(extras.draft);
	}, [busy, extras.draft, ownsDraft, resume]);
	const activeSeconds = () =>
		clock
			? Math.floor(
					(clock.elapsed + (clock.running ? Date.now() - clock.running : 0)) /
						1000,
				)
			: 0;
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
		const data = snapshot(formRef.current, kind, rows, clock, restEnd);
		if (
			extras.draft &&
			!ownsDraft &&
			!window.confirm("Substituir o rascunho guardado?")
		)
			return;
		own(true);
		if (auto) void progress.save(data);
		else void change([{ category: "draft", key: "current", value: { data } }]);
	}
	function startClock() {
		if (
			auto &&
			extras.draft &&
			!ownsDraft &&
			!window.confirm("Substituir o rascunho guardado pelo novo treino?")
		)
			return;
		begin();
	}
	function begin() {
		const form = formRef.current;
		if (!form) return;
		own(auto || ownsDraft);
		options(false);
		complete(undefined);
		const now = Date.now();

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
		if (clock && !window.confirm("Sair do treino em andamento?")) return false;
		own(false);
		options(false);
		complete(undefined);
		tick(undefined);
		setRestEnd(0);
		setSeed(value);
		setEditing(edit);
		setGuided(false);
		expected.current = edit ? (library.originals[value.id] ?? "") : "";
		setKind(value.kind);
		setRows(
			value.kind === "strength" ? value.sets.length : value.rounds.length,
		);
		setFormKey((key) => key + 1);
		openTab("workout-form");
		requestAnimationFrame(() => formRef.current?.scrollIntoView());
		return true;
	}
	function reset() {
		own(false);
		options(false);
		tick(undefined);
		setRestEnd(0);
		setSeed(null);
		setEditing(false);
		setGuided(false);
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
				? Math.min((minutes ?? 0) * 60, activeSeconds())
				: editing
					? seed?.activeSeconds
					: undefined,
		};
		if (
			guided &&
			kind === "strength" &&
			!Array.from(fields.keys()).some((key) => key.startsWith("done-"))
		) {
			setMessage("Marque pelo menos uma série concluída.");
			return;
		}
		const candidate =
			kind === "strength"
				? {
						...common,
						kind,
						sets: readSets(fields),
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
			if (ownsDraft) {
				if (auto) void progress.save(null);
				else
					await change([
						{ category: "draft", key: "current", value: { data: null } },
					]);
			}
			reset();
			complete(entry);
			requestAnimationFrame(() =>
				document
					.getElementById("finishedWorkout")
					?.scrollIntoView({ block: "center" }),
			);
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
			{!busy && !persist && (
				<p>
					Modo temporário · Os registros ficam nesta aba até sair ou recarregar.
				</p>
			)}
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
			{section !== "workout-form" && clock && (
				<button
					className="sessionReturn"
					type="button"
					onClick={() => openTab("workout-form")}
				>
					<Icon name="lift" />
					Voltar ao treino <WorkoutClockDisplay clock={clock} />
				</button>
			)}
			{section === "workout-form" &&
				!clock &&
				!editing &&
				!busy &&
				extras.draft &&
				!ownsDraft && (
					<button
						type="button"
						className="sessionReturn"
						onClick={() => extras.draft && resume(extras.draft)}
					>
						<Icon name="play" />
						Retomar treino{" "}
						<small>
							{extras.draft.kind === "strength" ? "Musculação" : "Jiu-Jitsu"}
						</small>
					</button>
				)}
			{section === "workout-form" &&
				!clock &&
				!editing &&
				!seed &&
				!ownsDraft && (
					<div className="startShelf">
						<button type="button" onClick={() => openTab("fichas")}>
							<Icon name="journal" />
							<span>
								<b>Treinar com ficha</b>
								<small>
									{extras.templates.length
										? extras.templates
												.slice(0, 3)
												.map((t) => t.name)
												.join(" · ")
										: "Monte sua primeira rotina"}
								</small>
							</span>
							<Icon name="right" />
						</button>
					</div>
				)}
			{section === "workout-form" && completed && (
				<Summary
					entry={records.find((w) => w.id === completed.id) ?? completed}
					records={records}
					extras={extras}
					timezone={timezone}
				/>
			)}
			<div
				hidden={section !== "workout-form" || !clock}
				className={restEnd ? "restDock active" : "restDock"}
			>
				<RestTimer until={restEnd} setUntil={setRestEnd} />
			</div>
			<ExerciseNames records={records} />
			<div hidden={section !== "fichas"}>
				<Routines
					records={records}
					busy={busy}
					templates={extras.templates}
					change={change}
					start={(value) => {
						if (
							editing &&
							!window.confirm("Sair da edição para iniciar a ficha?")
						)
							return;
						if (
							auto &&
							!clock &&
							extras.draft &&
							!ownsDraft &&
							!window.confirm("Substituir o rascunho guardado por esta ficha?")
						)
							return;
						if (!reuse(value)) return;
						setGuided(value.kind === "strength");
						requestAnimationFrame(() => begin());
					}}
				/>
			</div>
			<form
				hidden={section !== "workout-form"}
				id="workout-form"
				className={clock ? "inSession" : ""}
				ref={formRef}
				key={formKey}
				onSubmit={(e) => {
					e.preventDefault();
					if (!busy) void submit(e.currentTarget);
				}}
			>
				<fieldset disabled={busy}>
					<legend>
						{editing
							? "Editar sessão"
							: clock
								? "Treino em andamento"
								: "Treino livre"}
					</legend>
					{guided && <input type="hidden" name="guided" value="1" />}
					{!editing && (
						<div className="actions sessionControls">
							{clock ? (
								<>
									<WorkoutClockDisplay clock={clock} />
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
									<button
										type="button"
										aria-expanded={showOptions}
										aria-label="Opções do treino"
										onClick={() => options(!showOptions)}
									>
										<Icon name="more" />
									</button>
									<button
										hidden={!showOptions}
										type="button"
										onClick={() => {
											tick(undefined);
											setRestEnd(0);
										}}
									>
										Parar cronômetro
									</button>
								</>
							) : (
								<button className="primary" type="button" onClick={startClock}>
									Iniciar agora
								</button>
							)}
							<button
								hidden={!!clock && !showOptions}
								type="button"
								onClick={saveDraft}
							>
								Guardar rascunho
							</button>
							{extras.draft && !clock && (
								<button
									type="button"
									onClick={() => {
										if (
											extras.draft &&
											window.confirm("Arquivar o rascunho guardado?")
										) {
											if (auto) void progress.save(null);
											else
												void change([
													{
														category: "draft",
														key: "current",
														value: { data: null },
													},
												]);
										}
									}}
								>
									Arquivar rascunho
								</button>
							)}
						</div>
					)}
					{progress.status &&
						(clock ||
							progress.status.includes("confirmação") ||
							progress.status.includes("arquivar")) && (
							<small className="saveHint" aria-live="polite">
								{progress.status}
							</small>
						)}
					<div className="controls sessionMeta">
						<label hidden={!!clock}>
							Modalidade
							<select
								value={kind}
								disabled={editing || !!clock}
								onChange={(e) => {
									const next =
										e.target.value === "strength" ? "strength" : "jiu";
									setGuided(false);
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
						<label hidden={!!clock}>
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
						<label hidden={!!clock}>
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
					{kind === "strength" ? (
						<SetEditor
							records={records}
							seed={seed?.kind === "strength" ? seed : undefined}
							draft={draft}
							planning={editing}
							guided={guided}
							active={!!clock}
							onRest={clock?.running ? setRestEnd : undefined}
						/>
					) : (
						<>
							{Array.from({ length: rows }, (_, i) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: The form adds and removes rows only at the end.
								<fieldset key={`${kind}-${i}`}>
									<legend>{`Round ${i + 1}`}</legend>
									<div className="controls">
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
									</div>
								</fieldset>
							))}
							<div className="actions">
								<button
									type="button"
									disabled={rows >= 50}
									onClick={() => setRows((n) => n + 1)}
								>
									Adicionar round
								</button>
								{rows > 0 && (
									<button type="button" onClick={() => setRows((n) => n - 1)}>
										Remover última linha
									</button>
								)}
							</div>
						</>
					)}
					<details className="finishNotes">
						<summary>Esforço e observações</summary>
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
						<label>
							Observações
							<textarea
								name="notes"
								maxLength={600}
								defaultValue={seed?.notes}
							/>
						</label>
					</details>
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
			<p role="status" className="sessionMessage">
				{message}
			</p>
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
								{deletingId === item.id ? (
									<>
										<button
											type="button"
											disabled={busy}
											onClick={async () => {
												const ok = await change([
													{
														category: "delete",
														key: item.id,
														value: { kind: "workout", deleted: true },
													},
												]);
												if (ok) setDeletingId(null);
											}}
										>
											Confirmar exclusão
										</button>
										<button type="button" onClick={() => setDeletingId(null)}>
											Cancelar
										</button>
									</>
								) : (
									<button
										type="button"
										disabled={busy}
										onClick={() => setDeletingId(item.id)}
									>
										Excluir sessão
									</button>
								)}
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
