"use client";
import { useState } from "react";
import { muscles } from "@/engines/training";
import {
	type Change,
	type Check,
	type Definition,
	type EventBody,
	groups,
	type Habit,
	periods,
	ratings,
	types,
} from "@/validation/journal";
import { muscle } from "@/validation/workouts";

type Save = (body: Change["body"], time?: string) => void;
const fields: Record<Check["period"], (keyof typeof ratings)[]> = {
	morning: [
		"energy",
		"sleepQuality",
		"fatigue",
		"mood",
		"stress",
		"motivation",
		"recovered",
		"soreness",
	],
	day: ["energy", "mood", "drive", "stress", "soreness", "fatigue"],
	evening: ["energy", "fatigue", "mood", "stress"],
	post: ["rpe", "performance", "difficulty", "fatigue", "soreness"],
};
function Score({
	label,
	name,
	value,
}: {
	label: string;
	name: string;
	value?: number;
}) {
	return (
		<label>
			{label}
			<select name={name} defaultValue={value ?? ""}>
				<option value="">—</option>
				{Array.from({ length: 11 }, (_, i) => (
					<option key={String(i)} value={i}>
						{i}
					</option>
				))}
			</select>
		</label>
	);
}
export function CheckinForm({
	initial,
	save,
	time,
	cancel,
}: {
	initial: Check;
	save: Save;
	time: string;
	cancel: () => void;
}) {
	const [period, setPeriod] = useState(initial.period);
	const [regions, setRegions] = useState(
		initial.muscles?.map((m) => m.muscle) ?? [],
	);
	const keys = fields[period];
	const [feeling, setFeeling] = useState<number | undefined>(initial.mood);
	const hasMood = keys.includes("mood");
	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				const f = new FormData(e.currentTarget);
				function score(key: string) {
					return f.get(key) ? Number(f.get(key)) : undefined;
				}
				save(
					{
						kind: "checkin",
						period,
						...Object.fromEntries(keys.map((k) => [k, score(k)])),
						muscles: regions.length
							? regions.map((m) => ({
									muscle: m,
									soreness: score(`${m}Pain`),
									fatigue: score(`${m}Fatigue`),
								}))
							: undefined,
						note: String(f.get("note")),
					},
					String(f.get("time")),
				);
			}}
		>
			<div className="jGrid">
				<label>
					Check-in
					<select
						value={period}
						onChange={(e) => setPeriod(e.target.value as Check["period"])}
					>
						{Object.entries(periods).map(([k, v]) => (
							<option value={k} key={k}>
								{v}
							</option>
						))}
					</select>
				</label>
				<label>
					Horário
					<input type="time" name="time" required defaultValue={time} />
				</label>
			</div>
			{hasMood && (
				<fieldset className="moodPicker">
					<legend>Humor</legend>
					{[0, 2, 5, 8, 10].map((n, i) => (
						<button
							type="button"
							key={n}
							aria-label={`Humor ${n} de 10`}
							aria-pressed={feeling === n}
							onClick={() => setFeeling(feeling === n ? undefined : n)}
						>
							<svg
								viewBox="0 0 36 36"
								aria-hidden="true"
								width="32"
								height="32"
								fill="none"
								stroke="currentColor"
								strokeWidth="2"
								strokeLinecap="round"
							>
								<circle cx="18" cy="18" r="15" />
								<path d={`M12 15v1m12-1v1M12 23q6 ${(i - 2) * 4} 12 0`} />
							</svg>
							{n}
						</button>
					))}
					<label>
						Nota de humor
						<select
							name="mood"
							value={feeling ?? ""}
							onChange={(e) =>
								setFeeling(e.target.value ? Number(e.target.value) : undefined)
							}
						>
							<option value="">Sem nota</option>
							{Array.from({ length: 11 }, (_, n) => (
								<option key={String(n)}>{n}</option>
							))}
						</select>
					</label>
				</fieldset>
			)}
			<p>De 0 a 10. Responda só o que quiser acompanhar.</p>
			<div className="jGrid">
				{keys
					.filter((k) => k !== "mood")
					.map((k) => (
						<Score key={k} label={ratings[k]} name={k} value={initial[k]} />
					))}
			</div>
			<details open={regions.length > 0}>
				<summary>Dor ou fadiga por músculo</summary>
				{regions.map((m) => {
					const old = initial.muscles?.find((i) => i.muscle === m);
					return (
						<div key={m}>
							<div className="jRow">
								<b>{muscles[m]}</b>
								<button
									type="button"
									onClick={() => setRegions(regions.filter((v) => v !== m))}
								>
									Remover região
								</button>
							</div>
							<div className="jGrid">
								<Score label="Dor" name={`${m}Pain`} value={old?.soreness} />
								<Score
									label="Fadiga local"
									name={`${m}Fatigue`}
									value={old?.fatigue}
								/>
							</div>
						</div>
					);
				})}
				<select
					aria-label="Adicionar músculo"
					value=""
					onChange={(e) => {
						if (e.target.value)
							setRegions([...regions, muscle.parse(e.target.value)]);
					}}
				>
					<option value="">+ Adicionar músculo</option>
					{muscle.options
						.filter((m) => !regions.includes(m))
						.map((m) => (
							<option value={m} key={m}>
								{muscles[m]}
							</option>
						))}
				</select>
			</details>
			<label>
				{period === "post" ? "Detalhes do treino e observações" : "Observações"}
				<textarea
					name="note"
					rows={2}
					maxLength={2000}
					defaultValue={initial.note}
				/>
			</label>
			{period === "evening" && (
				<p>Use a lista de hábitos abaixo para revisar o dia.</p>
			)}
			<Actions cancel={cancel} label="Salvar check-in" />
		</form>
	);
}

function Actions({ label, cancel }: { label: string; cancel: () => void }) {
	return (
		<div className="jRow">
			<button type="button" onClick={cancel}>
				Cancelar
			</button>
			<button className="jSave" type="submit">
				{label}
			</button>
		</div>
	);
}

export function HabitForm({
	habit,
	save,
	cancel,
}: {
	habit?: Habit;
	save: Save;
	cancel: () => void;
}) {
	const [type, setType] = useState<Definition["type"]>(
		habit?.type ?? "boolean",
	);
	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				const f = new FormData(e.currentTarget);
				const text = (k: string) => f.get(k)?.toString().trim();
				save({
					kind: "definition",
					name: text("name") ?? "",
					type,
					unit: type === "number" ? text("unit") : undefined,
					group: text("group") as Definition["group"],
					description: text("description"),
					goal: text("goal"),
					frequency: text("frequency") as Definition["frequency"],
					reminder: text("reminder") || undefined,
					options:
						type === "category"
							? text("options")
									?.split(",")
									.map((v) => v.trim())
							: undefined,
					favorite: f.has("favorite"),
					paused: f.has("paused"),
				});
			}}
		>
			<label>
				Nome do hábito
				<input name="name" maxLength={80} required defaultValue={habit?.name} />
			</label>
			<div className="jGrid">
				<label>
					Categoria
					<select name="group" defaultValue={habit?.group ?? "Personalizado"}>
						{groups.map((g) => (
							<option key={g}>{g}</option>
						))}
					</select>
				</label>
				<label>
					Resposta
					<select
						value={type}
						disabled={!!habit}
						onChange={(e) => setType(e.target.value as Definition["type"])}
					>
						{Object.entries(types).map(([k, v]) => (
							<option key={k} value={k}>
								{v}
							</option>
						))}
					</select>
				</label>
			</div>
			{type === "number" && (
				<label>
					Unidade
					<input
						required
						name="unit"
						maxLength={16}
						defaultValue={habit?.unit}
						readOnly={!!habit}
					/>
				</label>
			)}
			{type === "category" && (
				<label>
					Opções separadas por vírgula (2 a 20)
					{habit && " · preserve as anteriores"}
					<input
						name="options"
						required
						defaultValue={habit?.options?.join(", ")}
					/>
				</label>
			)}
			<label>
				Descrição
				<input
					name="description"
					maxLength={240}
					defaultValue={habit?.description}
				/>
			</label>
			<label>
				Meta pessoal
				<input name="goal" maxLength={80} defaultValue={habit?.goal} />
			</label>
			<div className="jGrid">
				<label>
					Frequência
					<select
						name="frequency"
						defaultValue={habit?.frequency ?? "flexible"}
					>
						<option value="flexible">Livre</option>
						<option value="daily">Diária</option>
						<option value="weekly">Semanal</option>
					</select>
				</label>
				<label>
					Lembrete no diário
					<input type="time" name="reminder" defaultValue={habit?.reminder} />
				</label>
				<label>
					<input
						type="checkbox"
						name="favorite"
						defaultChecked={habit?.favorite ?? true}
					/>{" "}
					Favorito
				</label>
				<label>
					<input type="checkbox" name="paused" defaultChecked={habit?.paused} />{" "}
					Pausar
				</label>
			</div>
			<Actions cancel={cancel} label="Salvar hábito" />
		</form>
	);
}

export function AnswerForm({
	habit,
	initial,
	time,
	save,
	cancel,
}: {
	habit: Habit;
	initial?: EventBody;
	time: string;
	save: Save;
	cancel: () => void;
}) {
	const { type, unit } = habit;
	const options = type === "boolean" ? ["Sim", "Não"] : habit.options;
	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				const f = new FormData(e.currentTarget),
					v = String(f.get("value"));
				save(
					{
						kind: "event",
						habit: habit.id,
						value:
							type === "boolean"
								? v === "Sim"
								: type === "count"
									? 1
									: ["scale", "duration", "number"].includes(type)
										? Number(v)
										: v,
						note: String(f.get("note")),
					},
					String(f.get("time")),
				);
			}}
		>
			<p>{habit.description}</p>
			<div className="jGrid">
				{type !== "count" &&
					(options ? (
						<label>
							Resposta
							<select
								name="value"
								required
								defaultValue={
									initial
										? type === "boolean"
											? initial.value
												? "Sim"
												: "Não"
											: String(initial.value)
										: ""
								}
							>
								<option value="">Escolha</option>
								{options.map((o) => (
									<option key={o}>{o}</option>
								))}
							</select>
						</label>
					) : type === "scale" ? (
						<label>
							Escala (0 a 10)
							<input
								type="number"
								required
								name="value"
								min={0}
								max={10}
								defaultValue={String(initial?.value ?? "")}
							/>
						</label>
					) : (
						<label>
							{unit ? `Quantidade (${unit})` : types[type]}
							<input
								name="value"
								type={type === "time" || type === "text" ? type : "number"}
								min={type === "duration" ? 0 : undefined}
								max={type === "duration" ? 1440 : undefined}
								step={
									type === "number" || type === "duration" ? "any" : undefined
								}
								maxLength={500}
								required
								defaultValue={String(initial?.value ?? "")}
							/>
						</label>
					))}
				<label>
					Horário
					<input type="time" name="time" required defaultValue={time} />
				</label>
			</div>
			<label>
				Observações
				<input name="note" maxLength={2000} defaultValue={initial?.note} />
			</label>
			<Actions cancel={cancel} label="Salvar registro" />
		</form>
	);
}
