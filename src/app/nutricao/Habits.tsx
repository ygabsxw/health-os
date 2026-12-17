"use client";

import { useState } from "react";
import { shift } from "@/engines/contracts";
import {
	type HabitRecord,
	type NutritionCommand,
	nutritionCommand,
	type WaterGoalRecord,
	waterGoalId,
} from "@/validation/nutrition";

export function Habits({
	day,
	habits,
	goal,
	busy,
	save,
}: {
	day: string;
	habits: HabitRecord[];
	goal: WaterGoalRecord | null;
	busy: boolean;
	save: (command: NutritionCommand) => Promise<boolean>;
}) {
	const [editing, setEditing] = useState<HabitRecord | null>(null);
	const [form, setForm] = useState(0);
	const [status, setStatus] = useState("");
	const daily = habits
		.filter((item) => item.day === day)
		.sort((a, b) => a.time.localeCompare(b.time));
	const water = daily.filter((item) => item.kind === "water");
	const creatine = daily.filter((item) => item.kind === "creatine");
	const sum = (items: HabitRecord[]) =>
		items.reduce((total, item) => total + item.amount, 0);
	const format = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
	async function send(value: unknown) {
		const parsed = nutritionCommand.safeParse(value);
		if (!parsed.success) {
			setStatus("Confira o horário e a quantidade.");
			return false;
		}
		setStatus("");
		return save(parsed.data);
	}
	return (
		<section>
			<h2>Água e creatina</h2>
			<dl className="nutrition-totals">
				<div>
					<dt>Água registrada</dt>
					<dd>
						{water.length ? `${format.format(sum(water))} mL` : "Sem registro"}
					</dd>
					{!!goal?.amount && (
						<small>Meta pessoal {format.format(goal.amount)} mL</small>
					)}
				</div>
				<div>
					<dt>Creatina registrada</dt>
					<dd>
						{creatine.length
							? `${format.format(sum(creatine))} g`
							: "Sem registro"}
					</dd>
				</div>
			</dl>
			<details>
				<summary>Meta pessoal de água</summary>
				<form
					key={goal?.revision ?? 0}
					onSubmit={(e) => {
						e.preventDefault();
						const fields = new FormData(e.currentTarget);
						void send({
							kind: "waterGoal",
							id: waterGoalId,
							previous: goal?.revision ?? 0,
							value: { amount: Number(fields.get("goal")) },
						});
					}}
				>
					<fieldset disabled={busy}>
						<div className="controls">
							<label>
								Meta de água (mL)
								<input
									name="goal"
									type="number"
									min="0"
									max="10000"
									required
									defaultValue={goal?.amount ?? undefined}
								/>
							</label>
							<button className="primary" type="submit">
								Salvar meta
							</button>
						</div>
						<p>Use zero para retirar a meta.</p>
					</fieldset>
				</form>
			</details>
			<form
				key={`${day}-${form}`}
				onSubmit={async (e) => {
					e.preventDefault();
					const fields = new FormData(e.currentTarget);
					const kind = editing?.kind ?? fields.get("kind");
					if (
						await send({
							kind,
							id: editing?.id ?? crypto.randomUUID(),
							previous: editing?.revision ?? 0,
							value: {
								day,
								time: fields.get("time"),
								amount: Number(fields.get("amount")),
							},
						})
					) {
						setEditing(null);
						setForm((n) => n + 1);
					}
				}}
			>
				<fieldset disabled={busy}>
					<legend>{editing ? "Editar lançamento" : "Registrar consumo"}</legend>
					<div className="controls">
						{editing ? (
							<p>{editing.kind === "water" ? "Água" : "Creatina"}</p>
						) : (
							<label>
								Tipo
								<select name="kind">
									<option value="water">Água (mL)</option>
									<option value="creatine">Creatina (g)</option>
								</select>
							</label>
						)}
						<label>
							Horário no dia selecionado
							<input
								name="time"
								type="time"
								required
								defaultValue={editing?.time}
							/>
						</label>
						<label>
							Quantidade (
							{editing
								? editing.kind === "water"
									? "mL"
									: "g"
								: "mL para água, g para creatina"}
							)
							<input
								name="amount"
								type="number"
								min="0"
								step="any"
								required
								defaultValue={editing?.amount}
							/>
						</label>
					</div>
					<button className="primary" type="submit">
						{editing ? "Salvar lançamento" : "Registrar consumo"}
					</button>
					{editing && (
						<div className="actions">
							<button
								type="button"
								onClick={() => {
									setEditing(null);
									setForm((n) => n + 1);
								}}
							>
								Cancelar edição
							</button>
						</div>
					)}
					<p role="status">{status}</p>
				</fieldset>
			</form>
			{daily.map((item) => (
				<article className="nutrition-card" key={item.id}>
					<p>
						{item.time} · {item.kind === "water" ? "Água" : "Creatina"} ·{" "}
						{format.format(item.amount)} {item.kind === "water" ? "mL" : "g"}
					</p>
					<div className="actions">
						<button
							type="button"
							disabled={busy}
							onClick={() => {
								setEditing(item);
								setForm((n) => n + 1);
							}}
						>
							Editar lançamento das {item.time}
						</button>
					</div>
				</article>
			))}
			<details>
				<summary>Registro de creatina por período</summary>
				<p>
					Doses positivas contam como dias com consumo. Zero registra um dia sem
					consumo. Dias sem lançamento ficam desconhecidos.
				</p>
				<ul>
					{[7, 30, 90].map((days) => {
						const start = shift(day, 1 - days);
						const seen = habits.filter(
							(item) =>
								item.kind === "creatine" &&
								item.day >= start &&
								item.day <= day,
						);
						const recorded = new Set(seen.map((item) => item.day));
						const consumed = new Set(
							seen.filter((item) => item.amount > 0).map((item) => item.day),
						);
						return (
							<li key={days}>
								{days} dias · {consumed.size} com consumo ·{" "}
								{recorded.size - consumed.size} com zero ·{" "}
								{days - recorded.size} sem registro
							</li>
						);
					})}
				</ul>
			</details>
		</section>
	);
}
