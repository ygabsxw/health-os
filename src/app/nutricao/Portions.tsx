import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { nutrientUnit, sumPortions } from "@/engines/nutrition";
import {
	type Food,
	type FoodRecord,
	food as foodSchema,
	nutrientLabels,
} from "@/validation/nutrition";
import { Icon } from "../dashboard/ui";

type Line = { id: number; key: string; amount: string; serving: boolean };
const fmt = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const normalize = (v: string) =>
	v.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
function LabelEntry({
	initialName,
	close,
	save,
}: {
	initialName: string;
	close: () => void;
	save: (food: Food, grams: number) => Promise<boolean>;
}) {
	const modal = useRef<HTMLDialogElement>(null);
	const [error, warn] = useState("");
	const [busy, wait] = useState(false);
	useEffect(() => {
		modal.current?.showModal();
	}, []);
	return (
		<dialog
			className="labelEntry"
			ref={modal}
			aria-label="Novo alimento"
			onCancel={(e) => {
				if (busy) e.preventDefault();
				else close();
			}}
		>
			<form
				onSubmit={async (e) => {
					e.preventDefault();
					e.stopPropagation();
					if (busy) return;
					const data = new FormData(e.currentTarget);
					const grams = Number(data.get("grams"));
					const per100 = Object.fromEntries(
						["kcal", "protein", "carbs", "fat"].map((key) => [
							key,
							data.get(key) ? (Number(data.get(key)) * 100) / grams : null,
						]),
					);
					const parsed = foodSchema.safeParse({
						name: data.get("label"),
						source: "Rótulo",
						serving: { name: "Porção", grams },
						per100,
					});
					if (!parsed.success) {
						warn(
							"Confira o nome e o peso. Informe ao menos um valor nutricional da porção.",
						);
						return;
					}
					wait(true);
					if (await save(parsed.data, grams)) close();
					else {
						wait(false);
						warn("Não foi possível salvar o alimento. Tente novamente.");
					}
				}}
			>
				<fieldset disabled={busy}>
					<legend>Novo alimento</legend>
					<label>
						Nome do alimento
						<input
							name="label"
							defaultValue={initialName}
							required
							maxLength={100}
						/>
					</label>
					<label>
						Peso da porção no rótulo (g)
						<input
							name="grams"
							required
							type="number"
							defaultValue="100"
							min="0.001"
							max="10000"
							step="any"
							inputMode="decimal"
						/>
					</label>
					<p>Use os valores dessa porção. Deixe em branco o que não souber.</p>
					<div className="labelGrid">
						{(["kcal", "protein", "carbs", "fat"] as const).map((key) => (
							<label key={key}>
								{nutrientLabels[key]} ({nutrientUnit(key)})
								<input
									type="number"
									inputMode="decimal"
									name={key}
									step="any"
									min="0"
								/>
							</label>
						))}
					</div>
					{error && <p role="alert">{error}</p>}
					<div className="actions">
						<button className="primary" type="submit">
							Salvar e adicionar
						</button>
						<button type="button" onClick={close}>
							Cancelar
						</button>
					</div>
				</fieldset>
			</form>
		</dialog>
	);
}

export function Portions({
	favoriteIds,
	recentIds,
	createFood,
	options,
	seed,
}: {
	createFood: (value: Food) => Promise<string | undefined>;
	options: Map<string, FoodRecord>;
	favoriteIds: string[];
	recentIds: string[];
	seed?: { foodId: string; foodRevision: number; grams: number }[];
}) {
	const [lines, set] = useState<Line[]>(() =>
		seed?.length
			? seed.map((s, id) => ({
					id,
					key: `${s.foodId}:${s.foodRevision}`,
					amount: String(s.grams),
					serving: false,
				}))
			: [{ id: 0, key: "", amount: "", serving: false }],
	);
	const [category, selectCategory] = useState("Todos");
	const [query, search] = useState("");
	const [host, open] = useState<Element | null>(null);
	const list = [...options.entries()];
	const seen = new Set<string>();
	const multiple = new Set<string>();
	for (const [, item] of list) {
		if (seen.has(item.id)) multiple.add(item.id);
		seen.add(item.id);
	}
	const full = lines.length >= 40 && lines.every((l) => l.key);

	const results = list.filter(
		([, f]) =>
			(query.trim() ||
				category === "Todos" ||
				(category === "Favoritos" ? favoriteIds : recentIds).includes(f.id)) &&
			normalize(`${f.name} ${f.aliases ?? ""}`).includes(normalize(query)),
	);
	function patch(id: number, values: Partial<Line>) {
		set(lines.map((l) => (l.id === id ? { ...l, ...values } : l)));
	}
	function add(key = "", grams = 100) {
		const empty = lines.find((l) => !l.key);
		if (empty && key)
			patch(empty.id, { key, amount: empty.amount || String(grams) });
		else if (lines.length < 40)
			set([
				...lines,
				{
					id: Math.max(...lines.map((l) => l.id)) + 1,
					key,
					amount: key ? String(grams) : "",
					serving: false,
				},
			]);
		search("");
	}
	function weight(l: Line) {
		return (
			Number(l.amount) *
			(l.serving ? (options.get(l.key)?.serving?.grams ?? 1) : 1)
		);
	}
	const selected = lines.flatMap((l) => {
		const food = options.get(l.key);
		return food && weight(l) > 0 ? [{ snapshot: food, grams: weight(l) }] : [];
	});
	return (
		<div className="portions">
			<label>
				Buscar alimento
				<input
					type="search"
					placeholder="Nome ou apelido"
					value={query}
					onChange={(e) => search(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							if (results.length === 1 && results[0]) add(results[0][0]);
						}
					}}
				/>
			</label>
			{!query && (recentIds.length > 0 || favoriteIds.length > 0) && (
				<div className="portionSteps">
					{["Todos", "Recentes", "Favoritos"].map((c) => (
						<button
							type="button"
							aria-pressed={category === c}
							key={c}
							onClick={() => selectCategory(c)}
						>
							{c}
						</button>
					))}
				</div>
			)}
			<div className="foodMatches">
				{!results.length && <p>Nenhum alimento encontrado.</p>}
				{results
					.slice(0, query || category !== "Todos" ? 12 : 4)
					.map(([key, f]) => (
						<button
							key={key}
							type="button"
							disabled={full}
							onClick={() => add(key)}
						>
							＋ {f.name}{" "}
							<small>
								{f.per100.kcal == null
									? ""
									: `${fmt.format(f.per100.kcal)} kcal / 100 g`}
							</small>
						</button>
					))}
			</div>
			{query.trim() && (
				<button
					className="newSet"
					type="button"
					disabled={full}
					onClick={(e) =>
						open(e.currentTarget.closest(".workspace") ?? document.body)
					}
				>
					+ Cadastrar pelo rótulo
				</button>
			)}
			{host &&
				createPortal(
					<LabelEntry
						initialName={query.trim().slice(0, 100)}
						close={() => open(null)}
						save={async (food, grams) => {
							const id = await createFood(food);
							if (!id) return false;
							add(`${id}:1`, grams);
							return true;
						}}
					/>,
					host,
				)}
			{lines.map((l, i) => {
				const food = options.get(l.key),
					portion = food?.serving;
				const grams = weight(l);
				return (
					<div className="portionLine" key={l.id}>
						<div className="liftHead">
							<strong>Porção {i + 1}</strong>
							{food && grams > 0 && (
								<small>
									{fmt.format(grams)} g
									{food.per100.kcal != null &&
										` · ${fmt.format((food.per100.kcal * grams) / 100)} kcal`}
								</small>
							)}
							{lines.length > 1 && (
								<button
									type="button"
									aria-label={`Remover porção ${i + 1}`}
									onClick={() => set(lines.filter((v) => v !== l))}
								>
									<Icon name="close" size={16} />
								</button>
							)}
						</div>
						<div className="portionGrid">
							<label>
								Alimento
								<select
									name="food"
									required
									value={l.key}
									onChange={(e) =>
										patch(l.id, {
											key: e.target.value,
											serving: false,
											amount: l.serving ? "" : l.amount,
										})
									}
								>
									<option value="">Selecione</option>
									{list.map(([key, item]) => (
										<option key={key} value={key}>
											{item.name}
											{multiple.has(item.id)
												? ` · revisão ${item.revision}`
												: ""}
										</option>
									))}
								</select>
							</label>
							<label>
								{portion ? "Quantidade na medida selecionada" : "Porção (g)"}
								<input
									name="amount"
									type="number"
									inputMode="decimal"
									min=".000001"
									step="any"
									max={10000 / (l.serving ? (portion?.grams ?? 1) : 1)}
									required
									value={l.amount}
									onChange={(e) => patch(l.id, { amount: e.target.value })}
								/>
							</label>
							{portion && (
								<label>
									Medida
									<select
										value={l.serving ? "serving" : "g"}
										onChange={(e) => {
											const serving = e.target.value === "serving";
											patch(l.id, {
												serving,
												amount: l.amount
													? String(
															Number(
																(grams / (serving ? portion.grams : 1)).toFixed(
																	8,
																),
															),
														)
													: "",
											});
										}}
									>
										<option value="g">Gramas</option>
										<option value="serving">
											{portion.name} ({portion.grams} g)
										</option>
									</select>
								</label>
							)}
							<input type="hidden" name="weight" value={grams} />
						</div>
						{food && (
							<div className="portionSteps">
								{(l.serving ? [0.5, 1, 2] : [50, 100, 150, 200]).map((n) => (
									<button
										key={n}
										type="button"
										onClick={() => patch(l.id, { amount: String(n) })}
									>
										{fmt.format(n)}
										{l.serving ? "" : " g"}
									</button>
								))}
							</div>
						)}
					</div>
				);
			})}
			<button
				type="button"
				className="newSet"
				disabled={lines.length >= 40}
				onClick={() => add()}
			>
				+ Adicionar porção
			</button>
			{selected.length > 0 && (
				<div className="macroPreview" aria-live="polite">
					<strong>
						Prévia · {selected.length} de {lines.length} porções
					</strong>
					<div>
						{sumPortions(selected).map(({ key, amount, missing }) => (
							<span key={key}>
								{nutrientLabels[key]}
								<b>
									{amount === null
										? "—"
										: `${fmt.format(amount)} ${nutrientUnit(key)}`}
								</b>
								{missing > 0 && amount != null && <small>Parcial</small>}
							</span>
						))}
					</div>
				</div>
			)}
		</div>
	);
}
