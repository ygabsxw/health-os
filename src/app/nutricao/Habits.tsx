"use client";
import { useState } from "react";
import { shift } from "@/engines/contracts";
import { sweatRate } from "@/engines/nutrition";
import {
	type HabitRecord,
	type NutritionCommand,
	nutritionCommand,
	type SweatRecord,
	type WaterGoalRecord,
	waterGoalId,
} from "@/validation/nutrition";

const format = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const label = (item: HabitRecord) =>
	item.kind === "water"
		? "Água"
		: item.kind === "creatine"
			? "Creatina"
			: item.name;
const describe = (item: HabitRecord) =>
	[
		item.time,
		label(item),
		`${format.format(item.amount)} ${item.kind === "water" ? "mL" : item.kind === "creatine" ? "g" : item.unit}`,
		item.note,
	]
		.filter(Boolean)
		.join(" · ");
const sum = (items: HabitRecord[]) => items.reduce((s, v) => s + v.amount, 0);
const fields = {
	minutes: "Duração (min)",
	before: "Peso antes (kg)",
	after: "Peso após (kg)",
	drink: "Líquido ingerido (mL)",
	urine: "Urina (mL)",
};
export function Habits({
	day,
	habits,
	goal,
	busy,
	save,
	sweat,
	defaultWater,
}: {
	day: string;
	habits: HabitRecord[];
	goal: WaterGoalRecord | null;
	busy: boolean;
	save: (command: NutritionCommand) => Promise<boolean>;
	sweat: SweatRecord[];
	defaultWater?: number;
}) {
	const [editing, edit] = useState<HabitRecord | null>(null);
	const [session, setSession] = useState<SweatRecord | null>(null);
	const [kind, setKind] = useState("water");
	const [status, setStatus] = useState("");
	const [revision, reset] = useState(0);
	const target = goal?.amount ?? defaultWater;
	const daily = habits
		.filter((v) => v.day === day)
		.sort((a, b) => a.time.localeCompare(b.time));
	const water = daily.filter((v) => v.kind === "water");
	const creatine = daily.filter((v) => v.kind === "creatine");
	const recent = habits
		.filter((v) => v.day <= day && v.day >= shift(day, -89))
		.sort((a, b) => b.day.localeCompare(a.day) || b.time.localeCompare(a.time));
	const groups = new Map<string, HabitRecord[]>();
	for (const item of recent) {
		if (item.kind === "water") continue;
		const key =
			item.kind === "creatine"
				? "Creatina"
				: `${item.name.toLocaleLowerCase("pt-BR")} (personalizado)`;
		const list = groups.get(key) ?? [];
		list.push(item);
		groups.set(key, list);
	}
	if (!groups.has("Creatina")) groups.set("Creatina", []);
	async function send(command: unknown) {
		const parsed = nutritionCommand.safeParse(command);
		setStatus(parsed.success ? "" : "Confira horários, nomes e quantidades.");
		return parsed.success && save(parsed.data);
	}
	function change(item: HabitRecord | null) {
		edit(item);
		setKind(item?.kind ?? "water");
		reset((n) => n + 1);
	}
	async function remove(item: HabitRecord | SweatRecord) {
		if (
			confirm("Remover lançamento?") &&
			(await send({
				kind: "remove",
				id: item.id,
				previous: item.revision,
				value: { target: "kind" in item ? item.kind : "sweat" },
			}))
		) {
			if (editing?.id === item.id) change(null);
			if (session?.id === item.id) setSession(null);
		}
	}
	return (
		<section id="habits">
			<h2>Água, creatina e suplementos</h2>
			<dl className="nutrition-totals">
				<div>
					<dt>Água registrada</dt>
					<dd>
						{water.length ? `${format.format(sum(water))} mL` : "Sem registro"}
					</dd>
					{!!target && (
						<>
							<small>
								Meta pessoal {format.format(target)} mL ·{" "}
								{Math.round((sum(water) * 100) / target)}%
							</small>
							<progress
								aria-label="Meta de água"
								max={target}
								value={sum(water)}
								className="water-progress"
							/>
						</>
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
			{!editing && (
				<div className="quickWater">
					{(goal?.shortcuts ?? [200, 350, 500]).map((v) => (
						<button
							type="button"
							key={v}
							disabled={busy}
							onClick={() =>
								void send({
									kind: "water",
									id: crypto.randomUUID(),
									previous: 0,
									value: {
										day,
										time: new Date().toTimeString().slice(0, 5),
										amount: v,
									},
								})
							}
						>
							+ {v} mL
						</button>
					))}
				</div>
			)}
			<details>
				<summary>Personalizar meta e atalhos</summary>
				<form
					key={goal?.revision ?? 0}
					onSubmit={(e) => {
						e.preventDefault();
						const data = new FormData(e.currentTarget);
						void send({
							kind: "waterGoal",
							id: waterGoalId,
							previous: goal?.revision ?? 0,
							value: {
								amount: Number(data.get("goal")),
								shortcuts: Array.from(
									new Set(String(data.get("shortcuts")).split(",").map(Number)),
								),
							},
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
									defaultValue={target}
									required
								/>
							</label>
							<label>
								Até quatro volumes em mL, separados por vírgula
								<input
									name="shortcuts"
									required
									defaultValue={(goal?.shortcuts ?? [200, 350, 500]).join(", ")}
								/>
							</label>
							<button type="submit">Salvar meta</button>
						</div>
						<p>Use zero para retirar a meta.</p>
					</fieldset>
				</form>
			</details>
			{[...groups].map(([name, entries]) => {
				const item = entries[0];
				return item &&
					"reminder" in item &&
					item.reminder &&
					!entries.some((v) => v.day === day) ? (
					<p key={name}>
						Lembrete no diário · {name} às {item.reminder}
					</p>
				) : null;
			})}
			<form
				key={revision}
				onSubmit={async (e) => {
					e.preventDefault();
					const data = new FormData(e.currentTarget);
					if (
						await send({
							kind,
							id: editing?.id ?? crypto.randomUUID(),
							previous: editing?.revision ?? 0,
							value: {
								day,
								time: data.get("time"),
								amount: Number(data.get("amount")),
								note: data.get("note") || undefined,
								...(kind === "supplement"
									? { name: data.get("name"), unit: data.get("unit") }
									: {}),
								...(kind === "water"
									? {}
									: { reminder: data.get("reminder") || undefined }),
							},
						})
					)
						change(null);
				}}
			>
				<fieldset disabled={busy}>
					<legend>{editing ? "Editar lançamento" : "Registrar consumo"}</legend>
					<div className="controls">
						<label>
							Tipo
							<select
								disabled={!!editing}
								value={kind}
								onChange={(e) => setKind(e.target.value)}
							>
								<option value="water">Água (mL)</option>
								<option value="creatine">Creatina (g)</option>
								<option value="supplement">Outro suplemento</option>
							</select>
						</label>
						{kind === "supplement" && (
							<>
								<label>
									Suplemento
									<input
										name="name"
										list="supplements"
										required
										maxLength={60}
										defaultValue={
											editing?.kind === "supplement" ? editing.name : ""
										}
									/>
								</label>
								<datalist id="supplements">
									{[...groups.values()].map(([v]) =>
										v?.kind === "supplement" ? (
											<option key={v.id} value={v.name} />
										) : null,
									)}
								</datalist>
								<label>
									Unidade
									<input
										name="unit"
										required
										maxLength={20}
										defaultValue={
											editing?.kind === "supplement" ? editing.unit : ""
										}
									/>
								</label>
							</>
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
							Quantidade{" "}
							{kind === "water" ? "(mL)" : kind === "creatine" ? "(g)" : ""}
							<input
								name="amount"
								type="number"
								required
								min={kind === "water" ? 1 : 0}
								step={kind === "water" ? 1 : "any"}
								defaultValue={editing?.amount}
							/>
						</label>
						{kind !== "water" && (
							<label>
								Lembrete diário ao abrir esta seção
								<input
									type="time"
									name="reminder"
									defaultValue={
										editing && "reminder" in editing
											? editing.reminder
											: undefined
									}
								/>
							</label>
						)}
						<label>
							Observações
							<input name="note" maxLength={300} defaultValue={editing?.note} />
						</label>
					</div>
					{kind === "water" ? (
						<div className="actions">
							{(goal?.shortcuts ?? [200, 350, 500]).map((v) => (
								<button
									key={v}
									type="button"
									onClick={(e) => {
										const input =
											e.currentTarget.form?.elements.namedItem("amount");
										if (input instanceof HTMLInputElement)
											input.value = String(v);
									}}
								>
									Usar {v} mL
								</button>
							))}
						</div>
					) : (
						<p>
							Registre zero para indicar que não tomou. Deixe o lembrete em
							branco para desativá-lo.
						</p>
					)}
					<button type="submit" className="primary">
						{editing ? "Salvar lançamento" : "Registrar consumo"}
					</button>
					{editing && (
						<button type="button" onClick={() => change(null)}>
							Cancelar edição
						</button>
					)}
				</fieldset>
			</form>
			<p role="status">{status}</p>
			{daily.map((item) => (
				<article className="nutrition-card" key={item.id}>
					<p>{describe(item)}</p>
					<div className="actions">
						<button type="button" disabled={busy} onClick={() => change(item)}>
							Editar lançamento das {item.time}
						</button>
						<button
							type="button"
							disabled={busy}
							onClick={() => void remove(item)}
						>
							Remover lançamento
						</button>
					</div>
				</article>
			))}
			<details>
				<summary>Adesão por suplemento · 7, 30 e 90 dias</summary>
				{[...groups].map(([name, entries]) => (
					<section key={name}>
						<h3>{name}</h3>
						{[7, 30, 90].map((days) => {
							const seen = entries.filter((v) => v.day >= shift(day, 1 - days));
							const recorded = new Set(seen.map((v) => v.day));
							const consumed = new Set(
								seen.filter((v) => v.amount > 0).map((v) => v.day),
							);
							return (
								<p key={days}>
									{days} dias · {consumed.size} com consumo ·{" "}
									{recorded.size - consumed.size} com zero ·{" "}
									{days - recorded.size} sem registro
								</p>
							);
						})}
					</section>
				))}
			</details>
			<details>
				<summary>Histórico de líquidos e suplementos · 90 dias</summary>
				{[...new Set(recent.map((v) => v.day))].map((date) => {
					const entries = recent.filter((v) => v.day === date);
					const liquids = entries.filter((v) => v.kind === "water");
					return (
						<details key={date}>
							<summary>
								{date} ·{" "}
								{liquids.length
									? `${format.format(sum(liquids))} mL`
									: "Água sem registro"}
							</summary>
							{entries.map((v) => (
								<p key={v.id}>{describe(v)}</p>
							))}
						</details>
					);
				})}
			</details>
			<details>
				<summary>Atividade e taxa de suor</summary>
				<p>
					Estimativa em L/h pela diferença de peso em kg mais líquido ingerido e
					menos urina em litros, dividida pela duração em horas. Compare
					condições semelhantes. Este cálculo não altera sua meta nem registra
					consumo.
				</p>
				<form
					key={session?.id ?? "new"}
					onSubmit={async (e) => {
						e.preventDefault();
						const form = e.currentTarget;
						const data = new FormData(form);
						if (
							await send({
								kind: "sweat",
								previous: session?.revision ?? 0,
								id: session?.id ?? crypto.randomUUID(),
								value: {
									day,
									time: data.get("time"),
									activity: data.get("activity"),
									environment: data.get("environment"),
									...Object.fromEntries(
										Object.keys(fields).map((k) => [k, Number(data.get(k))]),
									),
								},
							})
						) {
							form.reset();
							setSession(null);
						}
					}}
				>
					<fieldset disabled={busy}>
						<div className="controls">
							<label>
								Atividade
								<input
									name="activity"
									maxLength={80}
									required
									defaultValue={session?.activity}
								/>
							</label>
							<label>
								Ambiente
								<input
									name="environment"
									maxLength={80}
									defaultValue={session?.environment}
								/>
							</label>
							<label>
								Início
								<input
									type="time"
									name="time"
									required
									defaultValue={session?.time}
								/>
							</label>
							{(Object.keys(fields) as (keyof typeof fields)[]).map((k) => (
								<label key={k}>
									{fields[k]}
									<input
										name={k}
										type="number"
										step="any"
										min="0"
										required
										defaultValue={session?.[k]}
									/>
								</label>
							))}
						</div>
						<button type="submit">Salvar atividade</button>
						{session && (
							<button type="button" onClick={() => setSession(null)}>
								Cancelar
							</button>
						)}
					</fieldset>
				</form>
				{sweat
					.filter((v) => v.day <= day && v.day >= shift(day, -89))
					.map((item) => {
						const rate = sweatRate(item);
						return (
							<article className="nutrition-card" key={item.id}>
								<p>
									{item.day} · {item.time} · {item.activity} {item.environment}{" "}
									·{" "}
									{rate === null
										? "Revise as medidas"
										: `${format.format(rate)} L/h`}
								</p>
								{item.day === day && (
									<div className="actions">
										<button
											type="button"
											disabled={busy}
											onClick={() => setSession(item)}
										>
											Editar atividade
										</button>
										<button
											type="button"
											disabled={busy}
											onClick={() => void remove(item)}
										>
											Remover atividade
										</button>
									</div>
								)}
							</article>
						);
					})}
			</details>
		</section>
	);
}
