"use client";
import { useEffect, useRef, useState } from "react";
import { publicFoods } from "@/data/foods";
import { shift } from "@/engines/contracts";
import {
	allNutrients,
	nutrientKeys,
	nutrientUnit,
	recipePortions,
	snapshotItem,
} from "@/engines/nutrition";
import {
	type FavoriteRecord,
	type Food,
	type FoodRecord,
	type HabitRecord,
	type MealRecord,
	type NutritionCommand,
	type NutritionLibrary,
	nutrientLabels,
	nutritionCommand,
	type RecipeRecord,
	type SweatRecord,
	type WaterGoalRecord,
} from "@/validation/nutrition";
import { Habits } from "./Habits";
import { MultimodalIntake } from "./MultimodalIntake";

const format = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const ref = (id: string, revision: number) => `${id}:${revision}`;
const merge = <T extends { id: string }>(items: T[], item: T) => [
	item,
	...items.filter((existing) => existing.id !== item.id),
];

function Totals({
	items,
	goals,
}: {
	goals?: NutritionLibrary["goals"];
	items: MealRecord["items"];
}) {
	return (
		<dl className="nutrition-totals">
			{allNutrients(items).map(({ key, amount, missing }) => (
				<div key={key}>
					<dt>{nutrientLabels[key]}</dt>
					<dd>
						{amount === null
							? "—"
							: `${format.format(amount)} ${nutrientUnit(key)}`}
					</dd>
					{goals?.[key] != null && (
						<small>
							Meta {goals[key]} {nutrientUnit(key)}
						</small>
					)}
					{amount !== null && missing > 0 && (
						<small>Parcial · {missing} porções sem valor</small>
					)}
				</div>
			))}
		</dl>
	);
}

export function Nutrition({
	today,
	initialDay = today,
}: {
	today: string;
	initialDay?: string;
}) {
	const [day, setDay] = useState(initialDay);
	const [query, setQuery] = useState("");
	const [localFavorites, setFavorites] = useState<FavoriteRecord[]>([]);
	const [localSweat, setSweat] = useState<SweatRecord[]>([]);
	const [hidden, hide] = useState<string[]>([]);
	const [choices, choose] = useState<Record<number, string>>({});
	useEffect(() => {
		function sync() {
			if (location.hash === "#habits") setMode("habits");
		}
		sync();
		window.addEventListener("hashchange", sync);
		return () => window.removeEventListener("hashchange", sync);
	}, []);

	const [library, setLibrary] = useState<NutritionLibrary | null>(null);
	const [localFoods, setLocalFoods] = useState<FoodRecord[]>([]);
	const [localMeals, setLocalMeals] = useState<MealRecord[]>([]);
	const [localRecipes, setLocalRecipes] = useState<RecipeRecord[]>([]);
	const [localHabits, setLocalHabits] = useState<HabitRecord[]>([]);
	const [localGoal, setLocalGoal] = useState<WaterGoalRecord | null>(null);
	const [editingRecipe, setEditingRecipe] = useState<RecipeRecord | null>(null);
	const [recipeDraft, setRecipeDraft] = useState<Pick<
		RecipeRecord,
		"name" | "items"
	> | null>(null);
	const [editingFood, setEditingFood] = useState<FoodRecord | null>(null);
	const [editingMeal, setEditingMeal] = useState<MealRecord | null>(null);
	const [foodForm, setFoodForm] = useState(0);
	const [mealForm, setMealForm] = useState(0);
	const [rows, setRows] = useState([0]);
	const lastRow = useRef(0);
	const retry = useRef<{ signature: string; id: string } | null>(null);
	const [busy, setBusy] = useState(false);
	const [loading, setLoading] = useState(true);
	const [mode, setMode] = useState<"diary" | "catalog" | "recipes" | "habits">(
		"diary",
	);
	const [notice, setNotice] = useState("");

	useEffect(() => {
		const controller = new AbortController();
		setLoading(true);
		async function load() {
			try {
				const response = await fetch(
					`/api/nutrition?day=${encodeURIComponent(day)}`,
					{ signal: controller.signal, cache: "no-store" },
				);
				if (response.status === 401) {
					window.location.replace("/");
					return;
				}
				if (!response.ok) throw Error();
				const result = await response.json();
				if (!controller.signal.aborted) setLibrary(result);
			} catch {
				if (!controller.signal.aborted) {
					setLibrary(null);
					setNotice(
						"Banco indisponível. Você pode registrar dados temporários nesta aba.",
					);
				}
			} finally {
				if (!controller.signal.aborted) setLoading(false);
			}
		}
		void load();
		return () => controller.abort();
	}, [day]);

	const persist = library?.ready === true && library.canSave;
	const foods = [
		...(library?.foods ?? []).filter(
			(food) => !localFoods.some((local) => local.id === food.id),
		),
		...localFoods,
		...publicFoods,
	].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
	const favorites = [...localFavorites, ...(library?.favorites ?? [])];
	const favorite = (id: string) => favorites.find((item) => item.id === id);
	const sweat = [
		...localSweat,
		...(library?.sweat ?? []).filter(
			(item) => !localSweat.some((v) => v.id === item.id),
		),
	].filter((item) => !hidden.includes(`sweat${item.id}`));
	const week = [
		...(library?.history ?? []).filter(
			(item) => !localMeals.some((v) => v.id === item.id),
		),
		...(library?.meals ?? []).filter(
			(meal) => !localMeals.some((local) => local.id === meal.id),
		),
		...localMeals,
	]
		.filter(
			(item) =>
				item.day >= shift(day, -6) &&
				item.day <= day &&
				!hidden.includes(`meal${item.id}`),
		)
		.sort((a, b) => b.day.localeCompare(a.day));
	const meals = week.filter((item) => item.day === day);
	const recent = Array.from(
		new Set(week.flatMap((m) => m.items.map((i) => i.foodId))),
	);
	const rank = (id: string) =>
		favorite(id)?.active
			? -1
			: recent.includes(id)
				? recent.indexOf(id)
				: Infinity;
	foods.sort((a, b) => rank(a.id) - rank(b.id));
	const normalize = (text: string) =>
		text
			.toLowerCase()
			.normalize("NFD")
			.replace(/[\u0300-\u036f]/g, "");
	const matches = (food: Food) =>
		normalize([food.name, food.aliases].join(" ")).includes(
			normalize(query.trim()),
		);
	const options = new Map(
		foods.map((food) => [ref(food.id, food.revision), food]),
	);
	const recipes = [
		...(library?.recipes ?? []).filter(
			(item) => !localRecipes.some((local) => local.id === item.id),
		),
		...localRecipes,
	].filter((item) => !hidden.includes(`recipe${item.id}`));
	const habits = [
		...(library?.habits ?? []).filter(
			(item) => !localHabits.some((local) => local.id === item.id),
		),
		...localHabits,
	].filter((item) => !hidden.includes(item.kind + item.id));
	const seed =
		mode === "recipes" ? editingRecipe : (editingMeal ?? recipeDraft);
	for (const item of seed?.items ?? []) {
		const key = ref(item.foodId, item.foodRevision);
		if (!options.has(key))
			options.set(key, {
				...item.snapshot,
				id: item.foodId,
				revision: item.foodRevision,
			});
	}
	function openFood(value: FoodRecord | null) {
		setEditingFood(value);
		setFoodForm((n) => n + 1);
		setMode("catalog");
	}
	function openMeal(value: MealRecord | null) {
		setEditingMeal(value);
		setRecipeDraft(null);
		choose({});
		setMealForm((n) => n + 1);
		setMode("diary");
		setRows(value?.items.map((_, index) => index) ?? [0]);
		lastRow.current = value ? value.items.length - 1 : 0;
	}
	function openRecipe(value: RecipeRecord | null) {
		setEditingRecipe(value);
		choose({});
		setMealForm((n) => n + 1);
		setMode("recipes");
		setRows(value?.items.map((_, index) => index) ?? [0]);
		lastRow.current = value ? value.items.length - 1 : 0;
	}
	function fillMealFromRecipe(recipe: RecipeRecord, servings: number) {
		if (!Number.isFinite(servings) || servings <= 0 || servings > 100) return;
		openMeal(null);
		setRecipeDraft({
			name: recipe.name,
			items: recipePortions(recipe.items, recipe.servings, servings),
		});
		setRows(recipe.items.map((_, index) => index));
		lastRow.current = recipe.items.length - 1;
	}
	function fillMealFromDraft(
		name: string,
		items: Array<{ foodId: string; foodRevision: number; grams: number }>,
		extraFood?: FoodRecord,
	) {
		const resolved = items.flatMap((item) => {
			const food =
				extraFood &&
				extraFood.id === item.foodId &&
				extraFood.revision === item.foodRevision
					? extraFood
					: options.get(ref(item.foodId, item.foodRevision));
			return food ? [snapshotItem(item, food)] : [];
		});
		if (!resolved.length) return;
		openMeal(null);
		setRecipeDraft({ name, items: resolved });
		setRows(resolved.map((_, index) => index));
		lastRow.current = resolved.length - 1;
	}
	async function saveBarcodeFood(food: Food, grams: number) {
		const id = crypto.randomUUID();
		const ok = await save({
			kind: "food",
			id,
			previous: 0,
			value: food,
		});
		if (!ok) return;
		const created: FoodRecord = { ...food, id, revision: 1 };
		fillMealFromDraft(
			food.name.slice(0, 80),
			[{ foodId: id, foodRevision: 1, grams }],
			created,
		);
	}
	async function save(input: NutritionCommand) {
		const signature = JSON.stringify({
			...input,
			id: input.previous || input.kind === "favorite" ? input.id : null,
		});
		const id =
			retry.current?.signature === signature ? retry.current.id : input.id;
		retry.current = { signature, id };
		const command = { ...input, id };
		setBusy(true);
		setNotice("");
		try {
			const isTool = command.kind !== "food" && command.kind !== "meal";
			const localOnly =
				(isTool && !library?.tools) ||
				(["sweat", "supplement", "favorite"].includes(command.kind) &&
					!library?.advanced) ||
				(command.kind === "favorite" &&
					(localFavorites.some((v) => v.id === id) ||
						localFoods.some((v) => v.id === id))) ||
				localSweat.some((v) => v.id === id) ||
				(command.kind === "remove" &&
					[...localMeals, ...localRecipes].some((v) => v.id === id)) ||
				(command.kind === "food" &&
					localFoods.some((item) => item.id === id)) ||
				(command.kind === "meal" &&
					localMeals.some((item) => item.id === id)) ||
				(command.kind === "recipe" &&
					localRecipes.some((item) => item.id === id)) ||
				(command.kind === "waterGoal" && !!localGoal) ||
				localHabits.some((item) => item.id === id) ||
				("items" in command.value &&
					command.value.items.some((item) =>
						localFoods.some((food) => food.id === item.foodId),
					));
			if (persist && !localOnly) {
				const result = await fetch("/api/nutrition", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(command),
				});
				if (result.status === 401) {
					window.location.replace("/");
					return false;
				}
				if (result.status === 409) {
					setNotice(
						"O registro mudou em outra aba ou a revisão do alimento está indisponível. Recarregue a página e tente novamente.",
					);
					return false;
				}
				if (!result.ok) throw Error();
				const { record } = await result.json();
				setLibrary((current) => {
					if (!current) return current;
					switch (command.kind) {
						case "remove":
							return current;
						case "favorite":
							return {
								...current,
								favorites: merge(current.favorites ?? [], record),
							};
						case "sweat":
							return { ...current, sweat: merge(current.sweat ?? [], record) };
						case "supplement":
							return {
								...current,
								habits: merge(current.habits ?? [], {
									...record,
									kind: "supplement",
								}),
							};
						case "food":
							return { ...current, foods: merge(current.foods, record) };
						case "meal":
							return { ...current, meals: merge(current.meals, record) };
						case "recipe":
							return {
								...current,
								recipes: merge(current.recipes ?? [], record),
							};
						case "waterGoal":
							return { ...current, waterGoal: record };
						case "water":
						case "creatine":
							return {
								...current,
								habits: merge(current.habits ?? [], {
									...record,
									kind: command.kind,
								}),
							};
					}
				});
			} else if (command.kind === "favorite") {
				setFavorites((old) =>
					merge(old, { ...command.value, id, revision: command.previous + 1 }),
				);
			} else if (command.kind === "sweat") {
				setSweat((old) =>
					merge(old, { ...command.value, id, revision: command.previous + 1 }),
				);
			} else if (command.kind === "supplement") {
				setLocalHabits((old) =>
					merge(old, {
						...command.value,
						id,
						revision: command.previous + 1,
						kind: "supplement",
					}),
				);
			} else if (command.kind === "food") {
				setLocalFoods((current) =>
					merge(current, {
						...command.value,
						id,
						revision: command.previous + 1,
					}),
				);
			} else if (command.kind === "waterGoal") {
				setLocalGoal({ ...command.value, id, revision: command.previous + 1 });
			} else if (command.kind === "water" || command.kind === "creatine") {
				const kind = command.kind;
				const record = {
					...command.value,
					id,
					revision: command.previous + 1,
					kind,
				};
				setLocalHabits((current) => merge(current, record as HabitRecord));
			} else if (command.kind !== "remove") {
				const items = command.value.items.map((item) => {
					const food = options.get(ref(item.foodId, item.foodRevision));
					if (!food) throw Error();
					return snapshotItem(item, food);
				});

				if (command.kind === "recipe") {
					const recipe = {
						...command.value,
						items,
						id,
						revision: command.previous + 1,
					};
					setLocalRecipes((current) => merge(current, recipe));
				} else {
					const meal = {
						...command.value,
						items,
						id,
						revision: command.previous + 1,
					};
					setLocalMeals((current) => merge(current, meal));
				}
			}
			if (command.kind === "remove") {
				const target = command.value.target;
				hide((old) => [...old, target + id]);
				if (target === "meal") openMeal(null);
				if (target === "recipe") openRecipe(null);
			}
			retry.current = null;
			if (command.kind === "food") openFood(null);
			else if (command.kind === "meal") openMeal(null);
			else if (command.kind === "recipe") openRecipe(null);
			setNotice(
				persist && !localOnly
					? "Registro salvo."
					: "Alteração temporária nesta aba.",
			);
			return true;
		} catch {
			setNotice(
				"Não foi possível confirmar o registro. Confira a conexão e tente novamente.",
			);
			return false;
		} finally {
			setBusy(false);
		}
	}

	return (
		<>
			<nav className="toggle" aria-label="Seções de nutrição">
				<button
					type="button"
					aria-pressed={mode === "diary"}
					onClick={() => openMeal(null)}
				>
					Diário
				</button>
				<button
					type="button"
					aria-pressed={mode === "catalog"}
					onClick={() => setMode("catalog")}
				>
					Meus alimentos
				</button>
				<button
					type="button"
					aria-pressed={mode === "recipes"}
					onClick={() => openRecipe(null)}
				>
					Receitas
				</button>
				<button
					type="button"
					aria-pressed={mode === "habits"}
					onClick={() => setMode("habits")}
				>
					Água e creatina
				</button>
			</nav>
			<p>
				{loading
					? "Carregando catálogo e diário…"
					: persist
						? library.tools
							? "Registros salvos na conta."
							: "Alimentos e refeições podem ser salvos. Receitas e consumo ficam nesta aba até a migração 007."
						: "Modo temporário. Novos registros ficam na memória desta aba."}
			</p>
			<p role="status">{notice}</p>
			{mode === "habits" ? (
				<>
					<div className="controls">
						<label>
							Dia do registro
							<input
								type="date"
								min="1900-01-01"
								max={today}
								value={day}
								disabled={busy}
								onChange={(event) => {
									if (event.target.value && event.target.validity.valid)
										setDay(event.target.value);
								}}
							/>
						</label>
					</div>
					<Habits
						key={day}
						day={day}
						habits={habits}
						sweat={sweat}
						defaultWater={library?.goals?.waterMl}
						goal={localGoal ?? library?.waterGoal ?? null}
						busy={busy || loading}
						save={save}
					/>
				</>
			) : mode === "catalog" ? (
				<>
					<form
						key={foodForm}
						onSubmit={(event) => {
							event.preventDefault();
							const data = new FormData(event.currentTarget);
							const per100 = Object.fromEntries(
								nutrientKeys.map((key) => {
									const value = String(data.get(key) ?? "");
									return [key, value === "" ? null : Number(value)];
								}),
							);
							const result = nutritionCommand.safeParse({
								kind: "food",
								id: editingFood?.id ?? crypto.randomUUID(),
								previous: editingFood?.revision ?? 0,
								value: {
									name: data.get("name"),
									source: data.get("source"),
									aliases: data.get("aliases") || undefined,
									serving:
										data.get("unit") || data.get("weight")
											? {
													name: data.get("unit"),
													grams: Number(data.get("weight")),
												}
											: undefined,
									per100,
								},
							});
							if (result.success) void save(result.data);
							else
								setNotice(
									"Preencha nome, fonte e pelo menos um valor nutricional válido.",
								);
						}}
					>
						<fieldset disabled={busy || loading}>
							<legend>
								{editingFood ? "Editar alimento" : "Cadastrar alimento"}
							</legend>
							<div className="controls">
								<label>
									Nome
									<input
										name="name"
										maxLength={100}
										required
										defaultValue={editingFood?.name}
									/>
								</label>
								<label>
									Fonte do valor
									<input
										name="source"
										maxLength={120}
										placeholder="Ex. rótulo e marca"
										required
										defaultValue={editingFood?.source}
									/>
								</label>
							</div>
							<p>
								Use os valores por 100 g. Deixe em branco os dados que a fonte
								não informa.
							</p>
							<div className="controls">
								<label>
									Outros nomes
									<input
										name="aliases"
										maxLength={180}
										defaultValue={editingFood?.aliases}
									/>
								</label>
								<label>
									Unidade personalizada
									<input
										name="unit"
										placeholder="Ex. concha"
										defaultValue={editingFood?.serving?.name}
									/>
								</label>
								<label>
									Peso da unidade (g)
									<input
										type="number"
										name="weight"
										min=".001"
										max="10000"
										step="any"
										defaultValue={editingFood?.serving?.grams}
									/>
								</label>
							</div>
							<div className="controls">
								{nutrientKeys.map((key) => (
									<label key={key}>
										{nutrientLabels[key]} ({nutrientUnit(key)}) por 100 g
										<input
											name={key}
											type="number"
											step="any"
											min="0"
											max={
												key === "kcal"
													? 1000
													: nutrientUnit(key) === "mg"
														? 100000
														: 100
											}
											defaultValue={editingFood?.per100[key] ?? undefined}
										/>
									</label>
								))}
							</div>
							<button className="primary" type="submit">
								{editingFood ? "Salvar revisão" : "Cadastrar alimento"}
							</button>
							{editingFood && (
								<div className="actions">
									<button type="button" onClick={() => openFood(null)}>
										Cancelar edição
									</button>
								</div>
							)}
						</fieldset>
					</form>
					<section>
						<h2>Catálogo de alimentos</h2>
						<label>
							Buscar no catálogo
							<input
								type="search"
								value={query}
								onChange={(e) => setQuery(e.target.value)}
							/>
						</label>
						{!foods.length && <p>Seu catálogo está vazio.</p>}
						{foods.filter(matches).map((food) => (
							<article className="nutrition-card" key={food.id}>
								<h3>{food.name}</h3>
								<button
									type="button"
									aria-pressed={!!favorite(food.id)?.active}
									disabled={busy || loading}
									onClick={() =>
										void save({
											kind: "favorite",
											id: food.id,
											previous: favorite(food.id)?.revision ?? 0,
											value: { active: !favorite(food.id)?.active },
										})
									}
								>
									{favorite(food.id)?.active ? "★ Favorito" : "☆ Favoritar"}
								</button>
								<p>{food.source} · valores por 100 g</p>
								<Totals
									items={[
										snapshotItem(
											{
												foodId: food.id,
												foodRevision: food.revision,
												grams: 100,
											},
											food,
										),
									]}
								/>
								<div className="actions">
									<button
										type="button"
										disabled={busy}
										onClick={() =>
											openFood(
												publicFoods.some((item) => item.id === food.id)
													? { ...food, id: crypto.randomUUID(), revision: 0 }
													: food,
											)
										}
									>
										{publicFoods.some((item) => item.id === food.id)
											? "Copiar para editar"
											: "Editar alimento"}
									</button>
								</div>
							</article>
						))}
					</section>
				</>
			) : (
				<>
					{mode === "diary" && (
						<>
							<div className="controls">
								<label>
									Dia do diário
									<input
										type="date"
										min="1900-01-01"
										max={today}
										value={day}
										disabled={busy}
										onChange={(event) => {
											if (event.target.value && event.target.validity.valid) {
												openMeal(null);
												setDay(event.target.value);
											}
										}}
									/>
								</label>
							</div>
							<section aria-label="Totais do dia">
								<h2>Totais do dia</h2>
								<Totals
									items={meals.flatMap((meal) => meal.items)}
									goals={library?.goals}
								/>
								{meals.length > 0 && (
									<p>
										{
											new Set(
												meals.flatMap((m) => m.items.map((i) => i.foodId)),
											).size
										}{" "}
										alimentos distintos. Valores parciais incluem apenas as
										porções informadas.
									</p>
								)}
							</section>
							<details>
								<summary>Últimos 7 dias · copiar refeição</summary>
								{Array.from({ length: 7 }, (_, i) => shift(day, -i)).map(
									(date) => {
										const entries = week.filter((m) => m.day === date);
										return (
											<details key={date}>
												<summary>
													{date.split("-").reverse().join("/")} ·{" "}
													{entries.length || "Sem"} registro(s)
												</summary>
												{!!entries.length && (
													<Totals items={entries.flatMap((m) => m.items)} />
												)}
												{entries.map((m) => (
													<button
														key={m.id}
														type="button"
														disabled={busy || loading}
														onClick={() =>
															fillMealFromRecipe({ ...m, servings: 1 }, 1)
														}
													>
														Copiar {m.name} {m.time}
													</button>
												))}
											</details>
										);
									},
								)}
							</details>

							<MultimodalIntake
								catalog={foods}
								disabled={busy || loading}
								onApplyItems={(name, items) => fillMealFromDraft(name, items)}
								onSaveBarcodeFood={saveBarcodeFood}
							/>
						</>
					)}
					{!options.size ? (
						<div className="actions">
							<button type="button" onClick={() => openFood(null)}>
								Cadastrar primeiro alimento
							</button>
						</div>
					) : (
						<form
							key={mealForm}
							onSubmit={(event) => {
								event.preventDefault();
								const data = new FormData(event.currentTarget);
								const items = rows.map((row) => {
									const source = options.get(String(data.get(`food-${row}`)));
									return {
										foodId: source?.id,
										foodRevision: source?.revision,
										grams:
											Number(data.get(`grams-${row}`)) *
											(data.get(`unit-${row}`) === "serving"
												? (source?.serving?.grams ?? 1)
												: 1),
									};
								});
								const recipeMode = mode === "recipes";
								const editing = recipeMode ? editingRecipe : editingMeal;
								const result = nutritionCommand.safeParse({
									kind: recipeMode ? "recipe" : "meal",
									id: editing?.id ?? crypto.randomUUID(),
									previous: editing?.revision ?? 0,
									value: recipeMode
										? {
												name: data.get("name"),
												servings: Number(data.get("servings")),
												items,
											}
										: {
												name: data.get("name"),
												day,
												items,
												time: data.get("time") || undefined,
											},
								});
								if (result.success) void save(result.data);
								else setNotice("Confira o nome, os alimentos e as porções.");
							}}
						>
							<fieldset disabled={busy || loading}>
								<legend>
									{mode === "recipes"
										? editingRecipe
											? "Editar receita"
											: "Nova receita"
										: editingMeal
											? "Editar refeição"
											: "Registrar refeição"}
								</legend>
								<div className="controls">
									<label>
										{mode === "recipes"
											? "Nome da receita"
											: "Nome da refeição"}
										<input
											name="name"
											maxLength={80}
											required
											list={mode === "diary" ? "meal-names" : undefined}
											placeholder="Ex. Almoço"
											defaultValue={seed?.name}
										/>
									</label>
								</div>
								{mode === "recipes" && (
									<div className="controls">
										<label>
											Rendimento em porções
											<input
												name="servings"
												type="number"
												min="1"
												max="100"
												required
												defaultValue={editingRecipe?.servings ?? 1}
											/>
										</label>
									</div>
								)}
								{mode === "diary" && (
									<>
										<datalist id="meal-names">
											{["Café da manhã", "Almoço", "Jantar", "Lanche"].map(
												(name) => (
													<option key={name} value={name} />
												),
											)}
										</datalist>
										<label>
											Horário da refeição
											<input
												type="time"
												name="time"
												defaultValue={editingMeal?.time}
											/>
										</label>
									</>
								)}
								<label>
									Pesquisar alimentos · favoritos e recentes primeiro
									<input
										type="search"
										value={query}
										onChange={(e) => setQuery(e.target.value)}
										placeholder="Nome ou apelido"
									/>
								</label>
								{rows.map((row) => {
									const saved = seed?.items[row];
									const selected =
										choices[row] ??
										(saved ? ref(saved.foodId, saved.foodRevision) : "");
									const portion = options.get(selected)?.serving;
									return (
										<div className="controls" key={row}>
											<label>
												Alimento
												<select
													name={`food-${row}`}
													required
													value={selected}
													onChange={(e) =>
														choose({ ...choices, [row]: e.target.value })
													}
												>
													<option value="">Selecione</option>
													{[...options.entries()]
														.filter(
															([key, item]) =>
																key === selected || matches(item),
														)
														.map(([key, item]) => (
															<option key={key} value={key}>
																{item.name}
																{foods.some(
																	(food) => ref(food.id, food.revision) === key,
																)
																	? ""
																	: ` · revisão ${item.revision}`}
															</option>
														))}
												</select>
											</label>
											<label>
												{portion
													? "Quantidade na medida selecionada"
													: "Porção (g)"}
												<input
													name={`grams-${row}`}
													type="number"
													required
													min=".000001"
													max="10000"
													step="any"
													defaultValue={saved?.grams}
												/>
											</label>
											{portion && (
												<label>
													Medida
													<select key={selected} name={`unit-${row}`}>
														<option value="g">Gramas</option>
														<option value="serving">
															{portion.name} ({portion.grams} g)
														</option>
													</select>
												</label>
											)}
											{rows.length > 1 && (
												<div className="actions">
													<button
														type="button"
														onClick={() =>
															setRows((current) =>
																current.filter((key) => key !== row),
															)
														}
													>
														Remover porção
													</button>
												</div>
											)}
										</div>
									);
								})}
								<div className="actions">
									<button
										type="button"
										disabled={rows.length >= 40}
										onClick={() => {
											const key = ++lastRow.current;
											setRows((current) => [...current, key]);
										}}
									>
										Adicionar porção
									</button>
									{editingMeal && (
										<button type="button" onClick={() => openMeal(null)}>
											Cancelar edição
										</button>
									)}
								</div>
								<button className="primary" type="submit">
									{mode === "recipes"
										? "Salvar receita"
										: editingMeal
											? "Salvar revisão"
											: "Registrar refeição"}
								</button>
							</fieldset>
						</form>
					)}
					{mode === "recipes" ? (
						<section>
							<h2>Receitas salvas</h2>
							{!recipes.length && <p>Nenhuma receita salva.</p>}
							{recipes.map((recipe) => (
								<details key={recipe.id}>
									<summary>
										{recipe.name} · {recipe.servings} porções
									</summary>
									<p>Nutrientes de uma porção</p>
									<Totals
										items={recipePortions(recipe.items, recipe.servings, 1)}
									/>
									<div className="actions">
										<button
											type="button"
											disabled={busy}
											onClick={() => openRecipe(recipe)}
										>
											Editar receita
										</button>
										<button
											type="button"
											disabled={busy || loading}
											onClick={() => {
												if (confirm("Remover receita?"))
													void save({
														kind: "remove",
														id: recipe.id,
														previous: recipe.revision,
														value: { target: "recipe" },
													});
											}}
										>
											Remover receita
										</button>
										<button
											type="button"
											onClick={() =>
												openRecipe({
													...recipe,
													id: crypto.randomUUID(),
													revision: 0,
												})
											}
										>
											Duplicar receita
										</button>
									</div>
									<form
										onSubmit={(e) => {
											e.preventDefault();
											fillMealFromRecipe(
												recipe,
												Number(new FormData(e.currentTarget).get("servings")),
											);
										}}
									>
										<div className="controls">
											<label>
												Porções consumidas
												<input
													name="servings"
													type="number"
													min=".1"
													max="100"
													step="any"
													defaultValue="1"
													required
												/>
											</label>
											<button className="primary" disabled={busy} type="submit">
												Usar na refeição
											</button>
										</div>
									</form>
								</details>
							))}
						</section>
					) : (
						<section>
							<h2>Refeições registradas</h2>
							{!meals.length && <p>Nenhuma refeição neste dia.</p>}
							{meals.map((meal) => (
								<details key={meal.id}>
									<summary>
										{meal.time} {meal.name}
									</summary>
									<ul>
										{meal.items.map((item, index) => (
											// biome-ignore lint/suspicious/noArrayIndexKey: Saved meal items have stable positions within a revision.
											<li key={`${item.foodId}-${item.foodRevision}-${index}`}>
												{item.snapshot.name} · {format.format(item.grams)} g
											</li>
										))}
									</ul>
									<Totals items={meal.items} />
									<div className="actions">
										<button
											type="button"
											disabled={busy}
											onClick={() => openMeal(meal)}
										>
											Editar refeição
										</button>
										<button
											type="button"
											disabled={busy || loading}
											onClick={() => {
												if (confirm("Remover refeição?"))
													void save({
														kind: "remove",
														id: meal.id,
														previous: meal.revision,
														value: { target: "meal" },
													});
											}}
										>
											Remover refeição
										</button>
									</div>
								</details>
							))}
						</section>
					)}
				</>
			)}
		</>
	);
}
