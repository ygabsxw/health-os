import { useState } from "react";
import { localDay, shift } from "@/engines/contracts";
import { importKey, type Plan } from "@/validation/training";
import type { Workout } from "@/validation/workouts";
import type { TrainingProps } from "./MuscleReadiness";
import { SessionHR } from "./SessionHR";

const labels = {
	strength: "Musculação",
	jiu: "Jiu-Jitsu",
	cardio: "Cardio",
	rest: "Descanso",
};
export function Calendar({
	records,
	extras,
	timezone,
	busy,
	change,
	reuse,
}: TrainingProps & { reuse: (w: Workout, edit?: boolean) => void }) {
	const today = localDay(new Date(), timezone);
	const [date, pick] = useState(today);
	const [monthly, month] = useState(false);
	const [source, filter] = useState("");
	const [search, query] = useState("");
	const [minutes, duration] = useState("");
	const [rpe, intensity] = useState("");
	const [plan, edit] = useState<Plan>();
	const plans = extras.plans ?? [];
	const start = monthly
		? `${date.slice(0, 7)}-01`
		: shift(date, -((new Date(date).getUTCDay() + 6) % 7));
	const days = Array.from(
		{
			length: monthly
				? new Date(
						Date.UTC(+date.slice(0, 4), +date.slice(5, 7), 0),
					).getUTCDate()
				: 7,
		},
		(_, i) => shift(start, i),
	);
	const imports = extras.imports.map((item) => ({
		...item,
		uid: importKey(item),
	}));
	const sessions = [
		...records.map((w) => ({
			uid: w.id,
			start: w.startedAt,
			day: localDay(new Date(w.startedAt), timezone),
			minutes: w.minutes,
			rpe: w.rpe,
			label:
				w.kind === "strength"
					? labels.strength
					: labels.jiu + (w.gear === "gi" ? " Gi" : " No-Gi"),
			source: "manual",
			workout: w,
			sources: imports.filter((i) => extras.links[i.uid] === w.id),
		})),
		...imports
			.filter((i) => !extras.links[i.uid])
			.map((i) => ({
				uid: i.uid,
				start: i.start,
				day: i.day,
				minutes: i.seconds / 60,
				rpe: undefined,
				label: extras.labels?.[i.uid] ?? i.label,
				source: i.source,
				sources: [i],
				workout: undefined,
			})),
	]
		.filter(
			(s) =>
				(!source ||
					s.source === source ||
					s.sources.some((i) => i.source === source)) &&
				s.label.toLowerCase().includes(search.toLowerCase()) &&
				s.minutes >= Number(minutes) &&
				(!rpe || (s.rpe ?? -1) >= Number(rpe)),
		)
		.sort(
			(a, b) =>
				b.day.localeCompare(a.day) ||
				(b.start ?? "").localeCompare(a.start ?? ""),
		);
	const visible = sessions.filter((s) => days.includes(s.day));
	const planned = plans.filter((p) => days.includes(p.day));
	const save = ({ key, ...value }: Plan) =>
		change([{ category: "plan", key, value }]);
	return (
		<section className="training-calendar" id="calendario">
			<div className="muscle-title">
				<h2>Calendário de treinos</h2>
				<a href="#musculos">Ver prontidão</a>
			</div>
			<div className="toggle">
				{["Semana", "Mês"].map((n, i) => (
					<button
						type="button"
						key={n}
						aria-pressed={monthly === !!i}
						onClick={() => month(!!i)}
					>
						{n}
					</button>
				))}
			</div>
			<div className="controls">
				<button
					type="button"
					onClick={() => pick(monthly ? shift(start, -1) : shift(date, -7))}
				>
					← Anterior
				</button>
				<label>
					Data
					<input
						type="date"
						value={date}
						onChange={(e) => e.target.value && pick(e.target.value)}
					/>
				</label>
				<button type="button" onClick={() => pick(shift(start, days.length))}>
					Próximo →
				</button>
			</div>
			<div className="calendar-days">
				{["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((d) => (
					<small key={d}>{d}</small>
				))}
				{days.map((d, i) => (
					<button
						type="button"
						key={d}
						aria-pressed={date === d}
						style={
							i === 0
								? { gridColumnStart: ((new Date(d).getUTCDay() + 6) % 7) + 1 }
								: undefined
						}
						onClick={() => pick(d)}
					>
						{d.slice(-2)}
						<small>
							{planned.filter((p) => p.day === d).length} /{" "}
							{visible.filter((s) => s.day === d).length}
						</small>
					</button>
				))}
			</div>
			<p>
				Planejados / registrados · {planned.filter((p) => p.done).length} de{" "}
				{planned.length} planos concluídos · {visible.length} registros (
				{Math.round(visible.reduce((n, s) => n + s.minutes, 0))} min)
			</p>
			<p>
				Vínculos confirmados contam uma vez. Confira as coincidências em{" "}
				<a href="#vinculos">Reconciliação</a>.
			</p>
			{plans
				.filter((p) => p.day === date)
				.map((p) => {
					const t = extras.templates.find((t) => t.key === p.template);
					return (
						<div key={p.key} className="actions">
							<b>
								{p.title} · {labels[p.kind]} {p.minutes && `${p.minutes} min`}
							</b>
							<button
								type="button"
								disabled={busy}
								onClick={() => save({ ...p, done: !p.done })}
							>
								{p.done ? "Reabrir" : "Marcar concluído"}
							</button>
							<button type="button" onClick={() => edit(p)}>
								Editar plano
							</button>
							{t && (
								<button type="button" onClick={() => reuse(t.workout)}>
									Iniciar {t.name}
								</button>
							)}
						</div>
					);
				})}
			<details open={plan !== undefined || undefined}>
				<summary>
					{plan ? "Editar planejamento" : "Planejar sessão ou repouso"}
				</summary>
				<form
					className="controls"
					key={plan?.key ?? date}
					onSubmit={async (e) => {
						e.preventDefault();
						const form = e.currentTarget,
							data = new FormData(form);
						const t = extras.templates.find(
							(t) => t.key === data.get("template"),
						);
						const kind = t?.workout.kind ?? (data.get("kind") as Plan["kind"]);
						if (
							await save({
								key: plan?.key ?? crypto.randomUUID(),
								day: String(data.get("date")),
								kind,
								title:
									String(data.get("title")).trim() || t?.name || labels[kind],
								minutes: Number(data.get("minutes")) || t?.workout.minutes,
								template: t?.key,
								done: plan?.done ?? false,
							})
						) {
							edit(undefined);
							form.reset();
						}
					}}
				>
					<label>
						Dia
						<input
							type="date"
							required
							name="date"
							defaultValue={plan?.day ?? date}
						/>
					</label>
					<label>
						Atividade
						<select name="kind" defaultValue={plan?.kind}>
							{Object.entries(labels).map(([key, label]) => (
								<option value={key} key={key}>
									{label}
								</option>
							))}
						</select>
					</label>
					<label>
						Template (define a atividade)
						<select name="template" defaultValue={plan?.template}>
							<option value="">Sem template</option>
							{extras.templates.map((t) => (
								<option key={t.key} value={t.key}>
									{t.name}
								</option>
							))}
						</select>
					</label>
					<label>
						Título
						<input name="title" maxLength={80} defaultValue={plan?.title} />
					</label>
					<label>
						Minutos previstos
						<input
							name="minutes"
							type="number"
							min={1}
							max={720}
							defaultValue={plan?.minutes}
						/>
					</label>
					<button type="submit" className="primary" disabled={busy}>
						Salvar plano
					</button>
					{plan && (
						<>
							<button type="button" onClick={() => edit(undefined)}>
								Cancelar edição
							</button>
							<button
								type="button"
								disabled={busy}
								onClick={async () => {
									if (await save({ ...plan, cancelled: true })) edit(undefined);
								}}
							>
								Remover plano
							</button>
						</>
					)}
				</form>
			</details>
			<details>
				<summary>Filtrar e exportar histórico</summary>
				<div className="controls">
					<label>
						Buscar modalidade
						<input value={search} onChange={(e) => query(e.target.value)} />
					</label>
					<label>
						Origem
						<select value={source} onChange={(e) => filter(e.target.value)}>
							<option value="">Todas</option>
							<option value="manual">Manual</option>
							<option value="apple">Apple</option>
							<option value="fit">FIT</option>
							<option value="gpx">GPX</option>
							<option value="garmin">Garmin</option>
						</select>
					</label>
					<label>
						Minutos mínimos
						<input
							type="number"
							min="0"
							value={minutes}
							onChange={(e) => duration(e.target.value)}
						/>
					</label>
					<label>
						RPE mínimo
						<input
							type="number"
							min="0"
							max="10"
							value={rpe}
							onChange={(e) => intensity(e.target.value)}
						/>
					</label>
					<button
						type="button"
						disabled={!sessions.length}
						onClick={() => {
							const a = document.createElement("a");
							a.href = URL.createObjectURL(
								new Blob([JSON.stringify(sessions)], {
									type: "application/json",
								}),
							);
							a.download = "treinos.json";
							a.click();
							setTimeout(() => URL.revokeObjectURL(a.href), 1000);
						}}
					>
						Exportar {sessions.length} registros filtrados
					</button>
				</div>
			</details>
			{visible
				.sort((a, b) => Number(b.day === date) - Number(a.day === date))
				.map((s) => (
					<details key={s.uid}>
						<summary>
							{s.day} · {s.label} ({Math.round(s.minutes)} min) ·{" "}
							{[...new Set([s.source, ...s.sources.map((i) => i.source)])].join(
								" + ",
							)}
						</summary>
						{s.start && (
							<p>
								{new Date(s.start).toLocaleTimeString("pt-BR", {
									timeZone: timezone,
								})}{" "}
								–{" "}
								{new Date(
									Date.parse(s.start) + s.minutes * 60000,
								).toLocaleTimeString("pt-BR", { timeZone: timezone })}{" "}
								· RPE {s.rpe ?? "—"}
							</p>
						)}
						{s.workout && (
							<button
								type="button"
								onClick={() => s.workout && reuse(s.workout, true)}
							>
								Abrir registro
							</button>
						)}
						{s.sources.map((i) => (
							<div key={i.uid}>
								<p>
									{i.source} · {i.label} · FC média / máxima {i.avgHr ?? "—"} /{" "}
									{i.maxHr ?? "—"} bpm · {i.calories ?? "—"} kcal{" "}
									{i.distanceM !== undefined &&
										` · ${(i.distanceM / 1000).toFixed(2)} km`}
								</p>
								{i.activeSeconds !== undefined && (
									<p>
										Ativos {Math.round(i.activeSeconds)} s · Pausas{" "}
										{Math.round(i.seconds - i.activeSeconds)} s
									</p>
								)}
								{i.source === "garmin" && (
									<SessionHR id={i.key} workout={s.workout} />
								)}
								<form
									className="controls"
									onSubmit={(e) => {
										e.preventDefault();
										void change([
											{
												category: "classification",
												key: i.uid,
												value: {
													label: String(
														new FormData(e.currentTarget).get("label"),
													),
												},
											},
										]);
									}}
								>
									<label>
										Classificação
										<input
											name="label"
											maxLength={80}
											required
											defaultValue={extras.labels?.[i.uid] ?? i.label}
										/>
									</label>
									<button type="submit" disabled={busy}>
										Salvar classificação
									</button>
								</form>
							</div>
						))}
					</details>
				))}
		</section>
	);
}
