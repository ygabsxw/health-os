import { memo, useState } from "react";
import { muscles } from "@/engines/training";
import type { Draft } from "@/validation/training";
import type { Workout } from "@/validation/workouts";
import { Icon } from "../dashboard/ui";
import {
	catalog,
	exerciseVideos,
	frames,
	history,
	normalize,
	useExerciseCatalogVersion,
} from "./Strength";

type Strength = Extract<Workout, { kind: "strength" }>;
type Row = { id: string; values: Record<string, string>; done: boolean };
type Block = { id: string; name: string; sets: Row[] };
const PICKER_GROUPS: Array<{ label: string; keys: string[] }> = [
	{ label: "Todos", keys: [] },
	{ label: "Peito", keys: ["chest"] },
	{ label: "Costas", keys: ["back", "lats", "traps", "lumbar"] },
	{
		label: "Ombros",
		keys: ["shoulders", "frontDelts", "sideDelts", "rearDelts"],
	},
	{ label: "Bíceps", keys: ["biceps"] },
	{ label: "Tríceps", keys: ["triceps"] },
	{ label: "Quadríceps", keys: ["quads"] },
	{ label: "Posteriores", keys: ["hamstrings"] },
	{ label: "Glúteos", keys: ["glutes", "abductors"] },
	{ label: "Panturrilhas", keys: ["calves"] },
	{ label: "Abdômen", keys: ["abs"] },
	{ label: "Antebraços", keys: ["forearms", "arms", "adductors"] },
];
function lookup(name: string) {
	const key = normalize(name);
	return catalog.find(
		([title]) =>
			normalize(title) === key ||
			(key === "supino com halter" && title === "Supino com halteres"),
	);
}
export function Guide({ name }: { name: string }) {
	useExerciseCatalogVersion();
	const [open, setOpen] = useState(false);
	const [failedVideo, setFailedVideo] = useState<string>();
	const match = lookup(name);
	if (!match) return null;
	const [title, equipment, primary, secondary, hint] = match;
	const video = exerciseVideos[title];
	const photo = frames[title];
	const extension = photo?.startsWith("library/") ? "webp" : "jpg";
	return (
		<details
			className="motion"
			onToggle={(event) => {
				setOpen(event.currentTarget.open);
				if (!event.currentTarget.open) setFailedVideo(undefined);
			}}
		>
			<summary>
				<Icon name="play" size={15} />
				Ver execução {primary && <span>{muscles[primary]}</span>}
			</summary>
			{open &&
				(video && failedVideo !== video ? (
					// biome-ignore lint/a11y/useMediaCaption: These silent clips demonstrate movement visually.
					<video
						key={video}
						className="exerciseVideo"
						aria-label={`Execução de ${title}`}
						src={`/exercises/videos/${video}.mp4`}
						controls
						playsInline
						loop
						preload="metadata"
						onError={() => setFailedVideo(video)}
					/>
				) : photo ? (
					<div className="frames">
						{[0, 1].map((n) => (
							<figure key={n}>
								{/* biome-ignore lint/performance/noImgElement: Local static photos also work in the standalone Cloudflare build. */}
								<img
									loading="lazy"
									alt={`${title} · posição ${n + 1}`}
									src={`/exercises/${photo}/${n}.${extension}`}
								/>
								<figcaption>{n === 0 ? "Início" : "Movimento"}</figcaption>
							</figure>
						))}
					</div>
				) : (
					<p role="status">
						Vídeo indisponível no momento. Feche e abra a execução para tentar
						novamente.
					</p>
				))}
			<p>
				{equipment}
				{secondary && ` · Também trabalha ${muscles[secondary].toLowerCase()}`}
			</p>
			{hint && <p>{hint}</p>}
		</details>
	);
}
function initial(seed?: Strength, draft?: Draft) {
	const groups: Block[] = [];
	const fields = new Map(draft?.fields);
	for (let i = 0; i < (draft?.rows ?? seed?.sets.length ?? 1); i++) {
		const set = seed?.sets[i];
		const name = fields.get(`exercise-${i}`) ?? set?.exercise ?? "";
		const values: Record<string, string> = {};
		if (set)
			for (const [k, v] of Object.entries(set)) {
				if (k === "exercise" || v === undefined || v === false) continue;
				values[k === "rpe" ? "effort" : k === "rest" ? "pause" : k] = String(v);
			}
		for (const [key, value] of fields)
			if (key.endsWith(`-${i}`)) values[key.split("-")[0] as string] = value;
		const row = { id: String(i), values, done: fields.has(`done-${i}`) };
		const last = groups.at(-1);
		if (last && last.name === name && name) last.sets.push(row);
		else groups.push({ id: String(i), name, sets: [row] });
	}
	return groups;
}

export const SetEditor = memo(function SetEditor({
	seed,
	draft,
	records,
	planning = false,
	guided = false,
	onRest,
}: {
	seed?: Strength;
	draft?: Draft;
	records: Workout[];
	planning?: boolean;
	guided?: boolean;
	onRest?: (end: number) => void;
}) {
	const catalogVersion = useExerciseCatalogVersion();
	void catalogVersion;
	const [blocks, set] = useState(() => initial(seed, draft));
	const [search, filter] = useState("");
	const [group, setGroup] = useState("Todos");
	const [onlyVideo, setOnlyVideo] = useState(false);
	const [limit, setLimit] = useState(24);
	const [browse, show] = useState(false);
	const count = blocks.reduce((n, b) => n + b.sets.length, 0);
	const done = blocks.flatMap((b) => b.sets).filter((r) => r.done).length;
	const update = (id: string, patch: Partial<Block>) =>
		set((list) => list.map((b) => (b.id === id ? { ...b, ...patch } : b)));
	function rename(b: Block, name: string) {
		const prev = history(records, name)[0],
			match = lookup(name);
		update(b.id, {
			name,
			sets: b.sets.map((r) => ({
				...r,
				done: false,
				values: {
					...r.values,
					muscle: prev?.muscle ?? match?.[2] ?? "",
					secondary: prev?.secondary ?? match?.[3] ?? "",
				},
			})),
		});
	}
	function add(name: string) {
		const match = lookup(name);
		const id = crypto.randomUUID();
		if (blocks.length === 1 && blocks[0] && !blocks[0].name.trim()) {
			rename(blocks[0], name);
		} else
			set([
				...blocks,
				{
					id,
					name,
					sets: [
						{
							id,
							values: { muscle: match?.[2] ?? "", secondary: match?.[3] ?? "" },
							done: false,
						},
					],
				},
			]);
		filter("");
		show(false);
	}
	const words = normalize(search).split(/\s+/).filter(Boolean);
	const groupKeys =
		PICKER_GROUPS.find((item) => item.label === group)?.keys ?? [];
	const results = browse
		? catalog.filter(([title, equipment, muscle, secondary, , alias]) => {
				if (onlyVideo && !exerciseVideos[title]) return false;
				if (
					groupKeys.length > 0 &&
					(!muscle || !groupKeys.includes(muscle)) &&
					(!secondary || !groupKeys.includes(secondary))
				) {
					return false;
				}
				const keywords = normalize(
					[
						title,
						equipment,
						alias,
						muscle && muscles[muscle],
						secondary && muscles[secondary],
					].join(" "),
				);
				return words.every((word) => keywords.includes(word));
			})
		: [];

	return (
		<div className="liftEditor">
			<div className="liftHead">
				<b>
					{blocks.length} {blocks.length === 1 ? "exercício" : "exercícios"}
				</b>
				<span>
					{planning ? count : `${done} de ${count}`}{" "}
					{count === 1 ? "série" : "séries"}
					{planning ? "" : count === 1 ? " feita" : " feitas"}
				</span>
			</div>
			{!planning && <progress value={done} max={count} />}
			{blocks.map((b, index) => {
				const start = blocks
					.slice(0, index)
					.reduce((n, g) => n + g.sets.length, 0);
				const previous = history(records, b.name)[0];
				function move(delta: number) {
					const list = [...blocks];
					list.splice(index, 1);
					list.splice(index + delta, 0, b);
					set(list);
				}
				return (
					<article key={b.id} className="liftBlock">
						<div className="liftHead">
							<label>
								Exercício
								<input
									value={b.name}
									list="exercise-names"
									maxLength={80}
									placeholder="Ex. Supino com halteres"
									required={!done || b.sets.some((r) => r.done)}
									onChange={(e) => rename(b, e.target.value)}
								/>
							</label>
							{blocks.length > 1 && (
								<div className="liftSort">
									<button
										type="button"
										aria-label="Mover para cima"
										disabled={!index}
										onClick={() => move(-1)}
									>
										↑
									</button>
									<button
										type="button"
										aria-label="Mover para baixo"
										disabled={index === blocks.length - 1}
										onClick={() => move(1)}
									>
										↓
									</button>
									<button
										type="button"
										aria-label="Remover exercício"
										onClick={() => set(blocks.filter((v) => v !== b))}
									>
										<Icon name="close" size={16} />
									</button>
								</div>
							)}
						</div>
						<Guide name={b.name} />
						{previous && (
							<p>
								Última série · {previous.kg} kg × {previous.reps} reps
							</p>
						)}
						{b.sets.map((row, j) => {
							const i = start + j;
							function patch(p: Partial<Row>) {
								update(b.id, {
									sets: b.sets.map((r) => (r === row ? { ...row, ...p } : r)),
								});
							}
							const bind = (k: string) => ({
								name: `${k}-${i}`,
								value: row.values[k] ?? "",
								onChange: (
									e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
								) => patch({ values: { ...row.values, [k]: e.target.value } }),
							});
							return (
								<div key={row.id} className="setLine" data-done={row.done}>
									<input type="hidden" name="setIndex" value={i} />
									<input type="hidden" name={`exercise-${i}`} value={b.name} />
									<div className="setGrid">
										<b>{j + 1}</b>
										<label>
											Repetições
											<input
												{...bind("reps")}
												type="number"
												inputMode="numeric"
												min="1"
												max="200"
												required={!done || row.done}
												placeholder="—"
											/>
										</label>
										<label>
											Carga (kg)
											<input
												{...bind("kg")}
												type="number"
												inputMode="decimal"
												min="0"
												max="1500"
												step=".01"
												required={!done || row.done}
												placeholder="—"
											/>
										</label>
										{!planning && (
											<label className="setCheck">
												<input
													type="checkbox"
													name={`done-${i}`}
													checked={row.done}
													aria-label={`Concluir série ${j + 1} de ${b.name}`}
													disabled={
														!row.done &&
														(!b.name.trim() ||
															!(Number(row.values.reps) > 0) ||
															!row.values.kg)
													}
													onChange={() => {
														patch({ done: !row.done });
														const pause = Number(row.values.pause || 90);
														onRest?.(
															!row.done &&
																done + 1 < count &&
																pause > 0 &&
																pause <= 1800
																? Date.now() + pause * 1000
																: 0,
														);
													}}
												/>
												<Icon name="check" size={24} />
											</label>
										)}
										{b.sets.length > 1 && (
											<button
												type="button"
												aria-label={`Remover série ${j + 1}`}
												onClick={() =>
													update(b.id, {
														sets: b.sets.filter((r) => r !== row),
													})
												}
											>
												<Icon name="close" size={16} />
											</button>
										)}
									</div>
									<details>
										<summary>
											Detalhes da série {j + 1}
											{row.values.warmup ? " · Aquecimento" : ""}
											{row.values.pause ? ` · ${row.values.pause} s` : ""}
										</summary>
										<div className="controls">
											{(["muscle", "secondary", "stabilizer"] as const).map(
												(k, n) => (
													<label key={k}>
														{
															[
																"Músculo primário",
																"Músculo secundário",
																"Estabilizador",
															][n]
														}
														<select {...bind(k)}>
															<option value="">Sem indicação</option>
															{Object.entries(muscles).map(([key, text]) => (
																<option value={key} key={key}>
																	{text}
																</option>
															))}
														</select>
													</label>
												),
											)}
											{(
												[
													["rir", "Repetições em reserva", 10, 1],
													["effort", "RPE da série", 10, 0.5],
													["pause", "Descanso (s)", 1800, 1],
													["coefficient", "Peso primário", 1, 0.05],
													["secondaryCoefficient", "Peso secundário", 1, 0.05],
												] as const
											).map(([k, text, max, step]) => (
												<label key={k}>
													{text}
													<input
														type="number"
														min={0}
														max={max}
														placeholder={k === "pause" ? "90" : undefined}
														step={step}
														{...bind(k)}
													/>
												</label>
											))}
											<label>
												Lado
												<select {...bind("side")}>
													<option value="">Sem indicação</option>
													<option value="both">Ambos</option>
													<option value="left">Esquerdo</option>
													<option value="right">Direito</option>
												</select>
											</label>
											<label>
												Aquecimento{" "}
												<input
													className="warmup"
													type="checkbox"
													name={`warmup-${i}`}
													checked={!!row.values.warmup}
													onChange={(e) =>
														patch({
															values: {
																...row.values,
																warmup: e.target.checked ? "on" : "",
															},
														})
													}
												/>
											</label>
										</div>
									</details>
								</div>
							);
						})}
						<button
							className="newSet"
							type="button"
							disabled={count >= 100}
							onClick={() =>
								update(b.id, {
									sets: [
										...b.sets,
										{
											id: crypto.randomUUID(),
											done: false,
											values: { ...b.sets.at(-1)?.values, warmup: "" },
										},
									],
								})
							}
						>
							+ Adicionar série
						</button>
					</article>
				);
			})}
			<button
				className="newExercise"
				type="button"
				disabled={count >= 100}
				aria-expanded={browse}
				onClick={() => show(!browse)}
			>
				{browse
					? "Fechar catálogo"
					: !blocks[0]?.name && blocks.length === 1
						? "Escolher no catálogo"
						: "+ Adicionar exercício"}
			</button>
			{browse && count < 100 && (
				<div className="picker">
					<input
						type="search"
						aria-label="Buscar exercício"
						placeholder="Exercício, aparelho ou músculo"
						value={search}
						maxLength={80}
						onChange={(e) => {
							filter(e.target.value);
							setLimit(24);
						}}
						onKeyDown={(e) => {
							if (e.key === "Enter") e.preventDefault();
						}}
					/>
					<fieldset className="pickerFilters" aria-label="Filtros do catálogo">
						{PICKER_GROUPS.map((item) => (
							<button
								type="button"
								key={item.label}
								aria-pressed={group === item.label}
								onClick={() => {
									setGroup(item.label);
									setLimit(24);
								}}
							>
								{item.label}
							</button>
						))}
						<button
							type="button"
							aria-pressed={onlyVideo}
							onClick={() => {
								setOnlyVideo((v) => !v);
								setLimit(24);
							}}
						>
							Só com vídeo
						</button>
					</fieldset>
					<p>
						{results.length} {results.length === 1 ? "exercício" : "exercícios"}
					</p>
					{results.slice(0, limit).map(([title, equipment, muscle]) => (
						<button type="button" key={title} onClick={() => add(title)}>
							{title}
							<small>
								{muscle ? muscles[muscle] : equipment} ·{" "}
								{exerciseVideos[title] ? "Vídeo" : "Fotos"}
							</small>
						</button>
					))}
					{results.length > limit && (
						<button type="button" onClick={() => setLimit(limit + 24)}>
							Mostrar mais exercícios
						</button>
					)}
					<button type="button" onClick={() => add(search.trim())}>
						+ {search.trim() || "Exercício personalizado"}
					</button>
				</div>
			)}
			{!planning && (
				<p>
					{done
						? "O registro inclui apenas as séries marcadas."
						: guided
							? "Marque as séries feitas para concluir o treino."
							: "Marque cada série feita. Sem marcações, todas as séries preenchidas serão registradas."}
				</p>
			)}
		</div>
	);
});
