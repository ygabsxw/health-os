import { useState } from "react";
import { type Command, command, type Template } from "@/validation/training";
import type { Workout } from "@/validation/workouts";
import { Icon } from "../dashboard/ui";
import { Guide, SetEditor } from "./SetEditor";
import { readSets } from "./setFields";

export function Routines({
	templates,
	change,
	start,
	records,
	busy,
}: {
	templates: Template[];
	change: (actions: Command[]) => Promise<boolean>;
	start: (entry: Workout) => void;
	records: Workout[];
	busy: boolean;
}) {
	const [editing, edit] = useState<Template | null>();
	const [deleting, setDeleting] = useState<Template | null>(null);
	const [error, warn] = useState("");
	if (editing !== undefined) {
		const seed = editing?.workout;
		return (
			<form
				className="routineBuilder"
				onSubmit={async (e) => {
					e.preventDefault();
					const fields = new FormData(e.currentTarget);
					const parsed = command.safeParse({
						category: "template",
						key: editing?.key ?? crypto.randomUUID(),
						value: {
							name: fields.get("title"),
							order: editing?.order,
							workout: {
								...seed,
								kind: "strength",
								id: seed?.id ?? crypto.randomUUID(),
								startedAt: seed?.startedAt ?? new Date().toISOString(),
								minutes: Number(fields.get("duration")),
								activeSeconds: undefined,
								notes: fields.get("notes") || undefined,
								sets: readSets(fields),
							},
						},
					});
					if (!parsed.success) {
						warn("Confira nome, duração, carga e repetições.");
						return;
					}
					if (await change([parsed.data])) {
						edit(undefined);
						warn("");
					} else warn("Não foi possível salvar a ficha. Tente novamente.");
				}}
			>
				<fieldset disabled={busy}>
					<legend>{editing ? "Editar ficha" : "Nova ficha"}</legend>
					<div className="routineMeta">
						<label>
							Nome da ficha
							<input
								name="title"
								placeholder="Ex. Peito e tríceps"
								maxLength={80}
								required
								defaultValue={editing?.name}
							/>
						</label>
						<label>
							Duração prevista (min)
							<input
								type="number"
								inputMode="numeric"
								name="duration"
								min={1}
								max={720}
								defaultValue={seed?.minutes ?? 45}
								required
							/>
						</label>
					</div>
					<SetEditor
						records={records}
						planning
						seed={seed?.kind === "strength" ? seed : undefined}
					/>
					<label>
						Observações
						<textarea name="notes" maxLength={600} defaultValue={seed?.notes} />
					</label>
					{error && <p role="alert">{error}</p>}
					<div className="actions">
						<button type="submit" className="primary">
							Salvar ficha
						</button>
						<button
							type="button"
							onClick={() => {
								edit(undefined);
								warn("");
							}}
						>
							Cancelar
						</button>
					</div>
				</fieldset>
			</form>
		);
	}
	return (
		<div className="routineShelf">
			<div className="routineHero">
				<div>
					<h2>Minhas fichas</h2>
					<p>
						{templates.length
							? templates.length === 1
								? "1 ficha disponível"
								: `${templates.length} fichas disponíveis`
							: "Monte seu primeiro treino e reutilize quando quiser."}
					</p>
				</div>
				<button
					className="primary"
					type="button"
					disabled={busy}
					onClick={() => edit(null)}
				>
					+ Nova ficha
				</button>
			</div>
			<div className="routineTiles">
				{templates.map((t) => {
					const w = t.workout;
					const groups: { name: string; index: number; sets: string[] }[] = [];
					if (w.kind === "strength") {
						for (const row of w.sets) {
							const last = groups.at(-1);
							const description = `${row.reps} × ${row.kg.toLocaleString("pt-BR")} kg${row.warmup ? " (aquecimento)" : ""}`;
							if (last && last.name === row.exercise)
								last.sets.push(description);
							else
								groups.push({
									name: row.exercise,
									index: groups.length,
									sets: [description],
								});
						}
					}
					return (
						<article key={t.key}>
							<div className="liftHead">
								<h2>{t.name}</h2>
								<small>{w.minutes} min</small>
							</div>
							{w.kind === "strength" ? (
								<p>
									{groups.length}{" "}
									{groups.length === 1 ? "exercício" : "exercícios"} ·{" "}
									{w.sets.length} {w.sets.length === 1 ? "série" : "séries"}
								</p>
							) : (
								<p>Jiu-Jitsu · {w.rounds.length} rounds</p>
							)}
							{groups.map(({ name, index, sets }) => (
								<div key={index} className="routineItem">
									<b>{name}</b>
									<p>{sets.join("  ·  ")}</p>
									<Guide name={name} />
								</div>
							))}
							{w.notes && <p>{w.notes}</p>}
							<div className="actions">
								<button
									type="button"
									disabled={busy}
									className="primary"
									onClick={() => start(w)}
								>
									<Icon name="play" size={16} />
									Iniciar treino
								</button>
								{w.kind === "strength" && (
									<button type="button" disabled={busy} onClick={() => edit(t)}>
										Editar ficha
									</button>
								)}
								<button
									type="button"
									disabled={busy}
									onClick={() => setDeleting(t)}
								>
									Excluir
								</button>
							</div>
						</article>
					);
				})}
			</div>
			{deleting && (
				<dialog open className="confirmDialog" aria-label="Confirmar exclusão">
					<p>
						Excluir a ficha <strong>{deleting.name}</strong>?
					</p>
					<div className="confirmActions">
						<button type="button" onClick={() => setDeleting(null)}>
							Cancelar
						</button>
						<button
							type="button"
							className="primary"
							disabled={busy}
							onClick={async () => {
								const ok = await change([
									{
										category: "delete",
										key: deleting.key,
										value: { kind: "template", deleted: true },
									},
								]);
								if (ok) setDeleting(null);
							}}
						>
							Confirmar exclusão
						</button>
					</div>
				</dialog>
			)}
		</div>
	);
}
