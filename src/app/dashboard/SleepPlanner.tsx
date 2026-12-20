"use client";
import { useState } from "react";
import type { SleepEdit } from "@/db/sleep";
import { shift } from "@/engines/contracts";
import type { Overview } from "@/engines/overview";
import { planNight } from "@/engines/planner";
import { clockTime } from "@/validation/journal";
import { Spark } from "./Signals";
import { duration, format } from "./ui";

// Resolve wall times in the configured zone, not the browser's zone.
function instant(day: string, time: string, zone: string) {
	const wall = Date.parse(`${day}T${time}:00Z`);
	let t = wall;
	for (let i = 0; i < 4; i++) {
		const d = new Date(t);
		const date = d.toLocaleDateString("sv-SE", { timeZone: zone });
		const diff = wall - Date.parse(`${date}T${clockTime(d, zone)}:00Z`);
		if (!diff) return d.toISOString();
		t += diff;
	}
	throw Error();
}

export function SleepPlanner({
	data,
	reload,
}: {
	data: Overview;
	reload: () => void;
}) {
	const row = data.days.at(-1);
	const [wake, setWake] = useState(data.goals?.wakeTime ?? "07:00");
	const [message, setMessage] = useState("");
	const [saving, setSaving] = useState(false);
	const [edit, setEdit] = useState<SleepEdit>(
		row?.edit ?? {
			day: row?.day ?? data.today,
			revision: 0,
			sessions: [],
			noNaps: false,
			freeDay: null,
			quality: null,
		},
	);
	if (!row) return null;
	const day = row.day;
	const plan = planNight(
		data.days,
		data.goals?.sleepMinutes ?? 465,
		wake || "07:00",
		row.edit,
	);
	const heart = row.nightHeart ?? [];
	const nadir = heart.reduce<(typeof heart)[number] | undefined>(
		(min, v) => (!min || v.bpm < min.bpm ? v : min),
		undefined,
	);
	async function save(next: SleepEdit) {
		setMessage("");
		setSaving(true);
		try {
			const res = await fetch("/api/sleep", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(next),
			});
			if (res.status === 401) {
				window.location.assign("/");
				return;
			}
			if (!res.ok) {
				setMessage(
					res.status === 409
						? "Conflito de horário ou edição. Reabra a data."
						: "Confira os intervalos, a data de despertar e o tempo acordado.",
				);
				return;
			}
			reload();
		} catch {
			setMessage("Falha ao salvar a noite. Tente outra vez.");
		} finally {
			setSaving(false);
		}
	}
	return (
		<section className="tile signals sleepPlan">
			<h2>Planejar a próxima noite</h2>
			<div className="bar">
				<div>
					<strong className="signalValue">
						{plan.earlier} – {plan.bedtime}
					</strong>
					<p>Janela para deitar · {duration(plan.target)} de sono</p>
				</div>
				<label>
					Acordar às{" "}
					<input
						type="time"
						value={wake}
						onChange={(e) => setWake(e.target.value)}
					/>
				</label>
			</div>
			<details>
				<summary>O que muda seu horário</summary>
				<p>
					Meta de sono {duration(data.goals?.sleepMinutes ?? 465)} · déficit de
					5 noites {duration(plan.debt)} · Strain{" "}
					{format(plan.strain ?? null, "", 1)} · cochilos {duration(plan.nap)}
				</p>
			</details>
			<small>
				Estimativa com até 20 min para adormecer.{" "}
				<a href="/configuracoes">Salvar horário e meta ↗</a>
			</small>
			{nadir && (
				<>
					<h3>FC noturna · Apple Saúde</h3>
					<p>
						Mínima {nadir.bpm} bpm · intervalo iniciado às{" "}
						{clockTime(new Date(nadir.at), data.zone)}
					</p>
					<Spark
						large
						label="Mínimas de FC a cada cinco minutos"
						values={(() => {
							const firstAt = Date.parse(heart[0]?.at ?? nadir.at);
							const lastAt = Date.parse(heart.at(-1)?.at ?? nadir.at);
							const byAt = new Map(heart.map((h) => [Date.parse(h.at), h.bpm]));
							return Array.from(
								{ length: 1 + Math.round((lastAt - firstAt) / 300000) },
								(_, i) => byAt.get(firstAt + i * 300000) ?? null,
							);
						})()}
					/>
				</>
			)}
			{row.edit && (
				<p>
					Qualidade percebida {format(row.edit?.quality ?? null, "/10")} ·{" "}
					{row.edit?.sessions.some((s) => !s.nap)
						? "Noite corrigida manualmente"
						: "Original preservado"}
				</p>
			)}
			{data.persistence !== "demo" && (
				<details>
					<summary>Registrar ou corrigir sono e cochilos</summary>
					<p>
						Use o dia em que acordou. A noite manual substitui a importada no
						painel até você remover a correção. Registros de origem ficam
						preservados.
					</p>
					{!data.sleepReady && <p>Registro manual requer a migração 014.</p>}
					<fieldset
						disabled={
							saving || !data.sleepReady || data.persistence === "blocked"
						}
					>
						<div className="bar">
							<label>
								Qualidade (0–10)
								<input
									type="number"
									min={0}
									max={10}
									value={edit.quality ?? ""}
									onChange={(e) =>
										setEdit({
											...edit,
											quality:
												e.target.value === "" ? null : Number(e.target.value),
										})
									}
								/>
							</label>
							<label>
								Despertar{" "}
								<select
									value={edit.freeDay === null ? "" : String(edit.freeDay)}
									onChange={(e) =>
										setEdit({
											...edit,
											freeDay:
												e.target.value === ""
													? null
													: e.target.value === "true",
										})
									}
								>
									<option value="">Não informado</option>
									<option value="true">Livre</option>
									<option value="false">Compromisso</option>
								</select>
							</label>
							<label>
								<input
									type="checkbox"
									checked={edit.noNaps}
									disabled={edit.sessions.some((s) => s.nap)}
									onChange={(e) =>
										setEdit({ ...edit, noNaps: e.target.checked })
									}
								/>{" "}
								Sem cochilo
							</label>
						</div>
						{edit.sessions.map((s) => (
							<div className="measureRow" key={s.start}>
								<span>
									{s.nap ? "Cochilo" : "Noite"} ·{" "}
									{clockTime(new Date(s.start), data.zone)} –{" "}
									{clockTime(new Date(s.wake), data.zone)} · {s.awake} min
									acordado
								</span>
								<button
									type="button"
									onClick={() =>
										setEdit({
											...edit,
											sessions: edit.sessions.filter((other) => s !== other),
										})
									}
								>
									Remover
								</button>
							</div>
						))}
						<form
							className="bar"
							onSubmit={(e) => {
								e.preventDefault();
								const f = new FormData(e.currentTarget);
								try {
									const start = String(f.get("start")),
										end = String(f.get("end")),
										nap = f.get("type") === "nap";
									const entry = {
										start: instant(
											start > end ? shift(day, -1) : day,
											start,
											data.zone,
										),
										wake: instant(day, end, data.zone),
										nap,
										awake: Number(f.get("awake")),
									};
									if (
										entry.start >= entry.wake ||
										Date.parse(entry.wake) > Date.now() ||
										edit.sessions.some(
											(s) =>
												(nap || s.nap) &&
												entry.start < s.wake &&
												s.start < entry.wake,
										)
									)
										throw Error();
									setEdit({
										...edit,
										noNaps: nap ? false : edit.noNaps,
										sessions: [
											...edit.sessions.filter((s) => nap || s.nap),
											entry,
										],
									});
									setMessage(
										"Intervalo incluído. Salve a noite para confirmar.",
									);
									e.currentTarget.reset();
								} catch {
									setMessage(
										"Confira horários. Evite sobreposição e horários futuros.",
									);
								}
							}}
						>
							<select name="type" aria-label="Tipo de sono">
								<option value="main">Noite</option>
								<option value="nap">Cochilo</option>
							</select>
							<label>
								Início
								<input type="time" required name="start" />
							</label>
							<label>
								Fim
								<input type="time" required name="end" />
							</label>
							<label>
								Min acordado
								<input
									name="awake"
									type="number"
									defaultValue={0}
									min={0}
									max={1440}
									required
								/>
							</label>
							<button className="textBtn" type="submit">
								+ Incluir intervalo
							</button>
						</form>
						<button
							className="cta"
							type="button"
							onClick={() => void save(edit)}
						>
							Salvar noite
						</button>
					</fieldset>
					{message && <p role="status">{message}</p>}
				</details>
			)}
		</section>
	);
}
