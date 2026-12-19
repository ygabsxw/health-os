import { useState } from "react";
import { localDay } from "@/engines/contracts";
import { day, muscleRows, type Region } from "@/engines/muscle";
import { muscles } from "@/engines/training";
import { importKey, matches, type TrainingExtras } from "@/validation/training";
import { totals, type Workout } from "@/validation/workouts";

const catalog: [string, string, Region, Region?, string?][] = [
	[
		"Supino",
		"Barra · bench press",
		"chest",
		"triceps",
		"Desça a barra em direção ao peito e pressione para cima.",
	],
	["Supino inclinado", "Halteres · banco inclinado", "chest", "frontDelts"],
	["Flexão de braços", "Peso corporal · push-up", "chest", "triceps"],
	[
		"Agachamento",
		"Barra · squat",
		"quads",
		"glutes",
		"Flexione quadris e joelhos e volte à posição inicial.",
	],
	["Leg press", "Máquina · prensa de pernas", "quads", "glutes"],
	["Cadeira extensora", "Máquina · extensão de joelho", "quads"],
	["Mesa flexora", "Máquina · flexão de joelho", "hamstrings"],
	["Stiff", "Barra · levantamento romeno", "hamstrings", "glutes"],
	["Levantamento terra", "Barra · deadlift", "glutes", "hamstrings"],
	["Elevação pélvica", "Barra · hip thrust", "glutes"],
	["Barra fixa", "Peso corporal · pull-up", "lats", "biceps"],
	["Puxada alta", "Polia · pulldown", "lats", "biceps"],
	["Remada curvada", "Barra · row", "lats", "rearDelts"],
	["Desenvolvimento", "Halteres · shoulder press", "frontDelts", "triceps"],
	["Elevação lateral", "Halteres · lateral raise", "sideDelts"],
	["Rosca direta", "Barra · curl", "biceps", "forearms"],
	["Tríceps na polia", "Cabo · pushdown", "triceps"],
	["Prancha", "Peso corporal · plank", "abs"],
	["Panturrilha em pé", "Máquina · elevação de calcanhar", "calves"],
];
const normalize = (s: string) =>
	s.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
function history(records: Workout[], name: string) {
	return records.flatMap((w) =>
		w.kind === "strength"
			? w.sets
					.filter((s) => !s.warmup && normalize(s.exercise) === normalize(name))
					.map((s) => ({ ...s, at: Date.parse(w.startedAt) }))
			: [],
	);
}
export function Exercise({
	records,
	index,
	initial,
}: {
	records: Workout[];
	index: number;
	initial?: string;
}) {
	const [name, set] = useState(initial ?? "");
	const prior = history(records, name);
	const match = catalog.find((c) => normalize(c[0]) === normalize(name));
	return (
		<>
			<label>
				Exercício
				<input
					list="exercise-names"
					name={`exercise-${index}`}
					defaultValue={initial}
					required
					maxLength={80}
					placeholder="Buscar ou criar"
					onChange={(e) => {
						const value = e.target.value;
						set(value);
						const config = catalog.find(
							(c) => normalize(c[0]) === normalize(value),
						);
						const previous = history(records, value)[0];
						for (const key of ["muscle", "secondary"] as const) {
							const input = e.target.form?.elements.namedItem(
								`${key}-${index}`,
							);
							if (input instanceof HTMLSelectElement)
								input.value =
									previous?.[key] ?? config?.[key === "muscle" ? 2 : 3] ?? "";
						}
					}}
				/>
			</label>
			{match && (
				<p>
					{match[1]} · {match[4] ?? muscles[match[2]]}
				</p>
			)}
			{prior.length > 0 && (
				<details>
					<summary>
						Última série · {prior[0]?.kg} kg × {prior[0]?.reps}
					</summary>
					{prior.slice(0, 10).map((s, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: ordered history
						<p key={i}>
							{new Date(s.at).toLocaleDateString("pt-BR")} · {s.kg} kg ×{" "}
							{s.reps} · RIR {s.rir ?? "—"}
						</p>
					))}
				</details>
			)}
		</>
	);
}
export function ExerciseNames({ records }: { records: Workout[] }) {
	const names = new Map(catalog.map((c) => [c[0], c[1]]));
	for (const w of records)
		if (w.kind === "strength")
			for (const s of w.sets)
				if (!names.has(s.exercise)) names.set(s.exercise, "Meu exercício");
	return (
		<datalist id="exercise-names">
			{[...names].map(([name, alias]) => (
				<option key={name} value={name}>
					{alias}
				</option>
			))}
		</datalist>
	);
}
export function Progress({ records }: { records: Workout[] }) {
	const [selected, pick] = useState("");
	const names = [
		...new Set(
			records.flatMap((w) =>
				w.kind === "strength" ? w.sets.map((s) => s.exercise) : [],
			),
		),
	];
	const name = selected || names[0] || "";
	const sets = history(records, name);
	if (!names.length) return null;
	const sessions = [...Map.groupBy(sets, (s) => s.at)]
		.reverse()
		.map(([at, list]) => ({
			at,
			kg: Math.max(...list.map((s) => s.kg)),
			volume: list.reduce((sum, s) => sum + s.kg * s.reps, 0),
		}));
	const max = Math.max(1, ...sessions.map((s) => s.kg));
	return (
		<details>
			<summary>Progressão por exercício</summary>
			<label>
				Movimento
				<select value={name} onChange={(e) => pick(e.target.value)}>
					{names.map((n) => (
						<option key={n}>{n}</option>
					))}
				</select>
			</label>
			{sets.length ? (
				<>
					<p>
						Recorde de repetições em uma série ·{" "}
						{sets.reduce((n, s) => Math.max(n, s.reps), 0)} · Maior volume por
						sessão {Math.max(...sessions.map((s) => s.volume))} kg × reps
					</p>
					<p>
						Volume nos últimos 7 dias ·{" "}
						{sessions
							.filter((s) => s.at > Date.now() - 7 * day)
							.reduce((n, s) => n + s.volume, 0)}{" "}
						kg × reps
					</p>
					<p>Maior carga por sessão</p>
					{sessions.slice(-12).map((s) => (
						<p key={s.at}>
							{new Date(s.at).toLocaleDateString("pt-BR")}{" "}
							<meter max={max} value={s.kg} /> {s.kg} kg
						</p>
					))}
				</>
			) : (
				<p>Sem séries de trabalho.</p>
			)}
		</details>
	);
}
export function Summary({
	entry,
	records,
	extras,
	timezone,
}: {
	entry: Workout;
	records: Workout[];
	extras: TrainingExtras;
	timezone: string;
}) {
	const rows = muscleRows([entry], Date.now(), extras.settings).filter(
		(r) => r.state.last,
	);
	const prs =
		entry.kind === "strength"
			? [
					...new Set(
						entry.sets
							.filter((s) => {
								const prior = history(
									records.filter((w) => w.id !== entry.id),
									s.exercise,
								).filter((p) => p.at < Date.parse(entry.startedAt));
								return (
									!s.warmup && prior.length && prior.every((p) => p.kg < s.kg)
								);
							})
							.map((s) => s.exercise),
					),
				]
			: [];
	const links = extras.imports.filter(
		(i) =>
			!extras.links[importKey(i)] &&
			matches(i, entry, localDay(new Date(entry.startedAt), timezone)),
	);
	return (
		<article className="banner">
			<h3>
				Sessão concluída · {entry.minutes} min · RPE {entry.rpe ?? "—"}
			</h3>
			{entry.kind === "strength" && (
				<>
					<p>
						{entry.sets.filter((s) => !s.warmup).length} séries de trabalho ·{" "}
						{totals(entry).volume} kg × reps
					</p>
					{prs.length > 0 && <p>Recorde de carga · {prs.join(", ")}</p>}
					<p>
						{rows
							.map(
								(r) =>
									`${r.name} ${r.events.reduce((sum, e) => sum + e.sets, 0).toFixed(1)}`,
							)
							.join(" · ") || "Sem grupos mapeados"}
					</p>
					<a href="#musculos">Ver mapa muscular</a>
				</>
			)}
			{links.length > 0 && (
				<p>
					<a href="#vinculos">
						Conferir possíveis vínculos · {links.map((i) => i.label).join(", ")}
					</a>
				</p>
			)}
		</article>
	);
}
