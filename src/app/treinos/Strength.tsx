import { useEffect, useMemo, useState } from "react";
import { localDay } from "@/engines/contracts";
import { day, muscleRows, type Region } from "@/engines/muscle";
import { muscles } from "@/engines/training";

import { importKey, matches, type TrainingExtras } from "@/validation/training";
import { totals, type Workout } from "@/validation/workouts";

type CatalogEntry = [string, string, Region?, Region?, string?, string?];
type LibraryJsonItem = {
	name: string;
	description: string;
	alias?: string;
	muscle?: string;
	secondary?: string;
	photo?: string;
	video?: string;
};
const originalCatalog: CatalogEntry[] = [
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
	[
		"Supino com halteres",
		"Banco reto · supino com halter",
		"chest",
		"triceps",
		"Deite no banco com os pés apoiados. Leve os halteres para cima do peito e retorne devagar, mantendo os antebraços alinhados.",
	],
	["Crucifixo com halteres", "Banco reto · fly", "chest", "frontDelts"],
	["Peck deck", "Máquina · voador", "chest", "frontDelts"],
	["Supino na máquina", "Máquina · chest press", "chest", "triceps"],
];
// Local exercise photos from https://github.com/yuhonas/free-exercise-db (Unlicense).
export const frames: Record<string, string> = {
	Supino: "Barbell_Bench_Press_-_Medium_Grip",
	"Supino inclinado": "Incline_Dumbbell_Press",
	"Flexão de braços": "Pushups",
	Agachamento: "Barbell_Squat",
	"Leg press": "Leg_Press",
	"Cadeira extensora": "Leg_Extensions",
	"Mesa flexora": "Lying_Leg_Curls",
	Stiff: "Stiff-Legged_Barbell_Deadlift",
	"Levantamento terra": "Barbell_Deadlift",
	"Elevação pélvica": "Barbell_Hip_Thrust",
	"Barra fixa": "Pullups",
	"Puxada alta": "Wide-Grip_Lat_Pulldown",
	"Remada curvada": "Bent_Over_Barbell_Row",
	Desenvolvimento: "Dumbbell_Shoulder_Press",
	"Elevação lateral": "Side_Lateral_Raise",
	"Rosca direta": "Barbell_Curl",
	"Tríceps na polia": "Triceps_Pushdown",
	Prancha: "Plank",
	"Panturrilha em pé": "Standing_Calf_Raises",
	"Supino com halteres": "Dumbbell_Bench_Press",
	"Crucifixo com halteres": "Dumbbell_Flyes",
	"Peck deck": "Butterfly",
	"Supino na máquina": "Machine_Bench_Press",
};
// Workout Free Videos (CC0). Map only matching movements and equipment.
export const exerciseVideos: Partial<Record<string, string>> = {
	Supino: "barbell-bench-press",
	"Flexão de braços": "push-up",
	Agachamento: "barbell-back-squat",
	"Leg press": "leg-press",
	"Cadeira extensora": "leg-extension",
	"Mesa flexora": "leg-curl",
	Stiff: "stiff-leg-deadlift",
	"Levantamento terra": "deadlifts",
	"Elevação pélvica": "barbell-hip-thrust",
	"Barra fixa": "wide-grip-pull-up",
	"Puxada alta": "lat-pull-down",
	"Remada curvada": "bent-over-row",
	"Elevação lateral": "dumbbell-lateral-raise",
	"Rosca direta": "standing-barbell-curl",
	"Tríceps na polia": "cable-tricep-extension-with-v-bar",
	"Panturrilha em pé": "standing-machine-calf-raise",
	"Supino com halteres": "dumbbell-bench-press",
	"Peck deck": "pec-dec",
};
function isRegion(value: string | undefined): value is Region {
	return value !== undefined && Object.hasOwn(muscles, value);
}

export const catalog: CatalogEntry[] = [...originalCatalog];
const originalPhotoIds = new Set(Object.values(frames));
let libraryPromise: Promise<void> | null = null;
const libraryListeners = new Set<() => void>();

export function ensureExerciseLibrary(): Promise<void> {
	if (typeof window === "undefined") return Promise.resolve();
	if (!libraryPromise) {
		libraryPromise = fetch("/data/exercise-library.json")
			.then((res) => (res.ok ? (res.json() as Promise<LibraryJsonItem[]>) : []))
			.then((entries) => {
				const existingNames = new Set(catalog.map((c) => c[0]));
				for (const entry of entries) {
					if (!existingNames.has(entry.name)) {
						existingNames.add(entry.name);
						catalog.push([
							entry.name,
							entry.description,
							isRegion(entry.muscle) ? entry.muscle : undefined,
							isRegion(entry.secondary) ? entry.secondary : undefined,
							undefined,
							entry.alias,
						]);
					}
					if (entry.photo)
						frames[entry.name] = originalPhotoIds.has(entry.photo)
							? entry.photo
							: `library/${entry.photo}`;
					if (entry.video) exerciseVideos[entry.name] = entry.video;
				}
				for (const notify of libraryListeners) notify();
			})
			.catch(() => {
				libraryPromise = null;
			});
	}
	return libraryPromise;
}

export function useExerciseCatalogVersion() {
	const [version, setVersion] = useState(0);
	useEffect(() => {
		const notify = () => setVersion((v) => v + 1);
		libraryListeners.add(notify);
		void ensureExerciseLibrary();
		return () => {
			libraryListeners.delete(notify);
		};
	}, []);
	return version;
}

export const normalize = (s: string) =>
	s.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
export function history(records: Workout[], name: string) {
	return records.flatMap((w) =>
		w.kind === "strength"
			? w.sets
					.filter((s) => !s.warmup && normalize(s.exercise) === normalize(name))
					.map((s) => ({ ...s, at: Date.parse(w.startedAt) }))
			: [],
	);
}
export function ExerciseNames({ records }: { records: Workout[] }) {
	const catalogVersion = useExerciseCatalogVersion();
	const entries = useMemo(() => {
		void catalogVersion;
		const names = new Map(
			originalCatalog.map(([name, alias]) => [name, alias]),
		);
		for (const w of records)
			if (w.kind === "strength")
				for (const s of w.sets)
					if (!names.has(s.exercise)) names.set(s.exercise, "Meu exercício");
		for (const [name, alias] of catalog.slice(
			originalCatalog.length,
			originalCatalog.length + 120,
		)) {
			if (!names.has(name)) names.set(name, alias);
		}
		return [...names];
	}, [records, catalogVersion]);
	return (
		<datalist id="exercise-names">
			{entries.map(([name, alias]) => (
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
	const workCount =
		entry.kind === "strength" ? entry.sets.filter((s) => !s.warmup).length : 0;
	return (
		<article className="banner" id="finishedWorkout">
			<h3>Sessão concluída</h3>
			<div className="sessionStats">
				<div>
					<small>Duração</small>
					<b>{entry.minutes} min</b>
				</div>
				{entry.kind === "strength" ? (
					<div>
						<small>Exercícios</small>
						<b>{new Set(entry.sets.map((s) => s.exercise)).size}</b>
					</div>
				) : (
					<div>
						<small>Rounds</small>
						<b>{entry.rounds.length}</b>
					</div>
				)}
				<div>
					<small>Esforço</small>
					<b>{entry.rpe !== undefined ? `${entry.rpe}/10` : "—"}</b>
				</div>
			</div>
			{entry.kind === "strength" && (
				<>
					<p>
						{workCount} {workCount === 1 ? "série" : "séries"} de trabalho ·{" "}
						{totals(entry).volume} kg × reps
					</p>
					{prs.length > 0 && <p>Recorde de carga · {prs.join(", ")}</p>}
					<details>
						<summary>Séries por grupo muscular</summary>
						<p>
							{rows
								.map(
									(r) =>
										`${r.name} ${r.events.reduce((sum, e) => sum + e.sets, 0).toFixed(1)}`,
								)
								.join(" · ") || "Sem grupos mapeados"}
						</p>
					</details>
					<a href="#musculos">Ver mapa muscular →</a>
				</>
			)}
			<div className="relatedLinks">
				<a
					href={`/journal?day=${localDay(new Date(entry.startedAt), timezone)}#pos-treino`}
				>
					Como me senti
				</a>
				<a href="#historico">Ver evolução</a>
			</div>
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
