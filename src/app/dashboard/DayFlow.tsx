"use client";

import { useEffect, useState } from "react";
import { dayEnd } from "@/engines/contracts";
import type { EnergyReport } from "@/engines/energy";
import { muscleSummary } from "@/engines/muscle";
import { sumPortions } from "@/engines/nutrition";
import type { Overview } from "@/engines/overview";
import { catalog, clockTime, type JournalData } from "@/validation/journal";
import type { NutritionLibrary } from "@/validation/nutrition";
import type { TrainingExtras } from "@/validation/training";
import type { Workout } from "@/validation/workouts";
import { Spark } from "./Signals";
import { format, Icon } from "./ui";

function useResource<T>(url: string | null) {
	const [data, setData] = useState<T | null | undefined>();
	useEffect(() => {
		if (!url) return;
		const controller = new AbortController();
		fetch(url, { cache: "no-store", signal: controller.signal })
			.then((r) => {
				if (!r.ok) throw Error();
				return r.json();
			})
			.then((value) => {
				if (!controller.signal.aborted) setData(value);
			})
			.catch(() => {
				if (!controller.signal.aborted) setData(null);
			});
		return () => controller.abort();
	}, [url]);
	return data;
}
export function Battery({ day, demo }: { day: string; demo: boolean }) {
	const data = useResource<EnergyReport>(
		demo ? null : `/api/energy?day=${day}`,
	);
	const curve = data?.[data.primary];
	const values = demo
		? [
				32, 40, 47, 53, 63, 76, 78, 76, 74, 67, 62, 60, 61, 62, 61, 60, 59, 51,
				49, 54,
			]
		: (curve?.points.flatMap((p) => (p.gap ? [null, p.value] : [p.value])) ??
			[]);
	const body = (
		<>
			<div>
				<span className="metricTitle">
					<Icon name="bolt" size={18} />
					Energy Battery
				</span>
				<strong>
					{format(demo ? 54 : (curve?.current ?? null))}
					<small> / 100</small>
				</strong>
				<small>
					{demo
						? "Curva sintética"
						: data?.primary === "garmin"
							? "Garmin Body Battery"
							: data === undefined
								? "Carregando…"
								: !data
									? "Energia indisponível"
									: "Health OS · estimativa"}
				</small>
			</div>
			<Spark label="Energia ao longo do dia" values={values} large />
			<div className="batteryDelta">
				<span>
					Recarga <b>{format(demo ? 53 : (curve?.charged ?? null), " pts")}</b>
				</span>
				<span>
					Drenagem <b>{format(demo ? 31 : (curve?.drained ?? null), " pts")}</b>
				</span>
				<small>
					{demo
						? "Demonstração"
						: curve
							? format(curve.coverage * 100, "% de cobertura")
							: ""}
				</small>
			</div>
		</>
	);
	return demo ? (
		<section className="tile batteryStrip">{body}</section>
	) : (
		<a href={`/energia?day=${day}`} className="tile batteryStrip">
			{body}
			<Icon name="right" />
		</a>
	);
}

export function DayFlow({ data, day }: { data: Overview; day: string }) {
	const [revision, refresh] = useState(0);
	const [busy, setBusy] = useState(false);
	const [notice, setNotice] = useState("");
	const [amount, setAmount] = useState("");
	const [retry, setRetry] = useState<{ body: string; kind: string } | null>(
		null,
	);
	const suffix = revision ? `#${revision}` : "";
	const food = useResource<NutritionLibrary>(
		`/api/nutrition?day=${day}${suffix}`,
	);
	const journal = useResource<JournalData>(
		`/api/journal?from=${day}&to=${day}${suffix}`,
	);
	const training = useResource<TrainingExtras & { items: Workout[] }>(
		"/api/workouts",
	);
	const muscles = training
		? muscleSummary(
				training.items,
				day === data.today ? Date.parse(data.at) : dayEnd(day, data.zone),
				training.settings,
			)
				.sort((a, b) => a.readiness - b.readiness)
				.slice(0, 3)
		: [];
	const plan = training?.plans?.find(
		(p) => p.day >= day && !p.done && !p.cancelled,
	);
	const meals = food?.meals.filter((m) => m.day === day) ?? [];
	const totals = sumPortions(meals.flatMap((m) => m.items)).filter(
		(v): v is typeof v & { key: "kcal" | "protein" | "carbs" | "fat" } =>
			["kcal", "protein", "carbs", "fat"].includes(v.key),
	);
	const goals = data.goals;
	const habits = food?.habits?.filter((h) => h.day === day) ?? [];
	const total = (k: string) => {
		const list = habits.filter((h) => h.kind === k);
		return list.length ? list.reduce((s, e) => s + e.amount, 0) : null;
	};
	const items = journal ? catalog(journal.entries) : [];
	const occurrences = new Map<string, number>();
	const timeline = [
		...(journal?.links ?? []),
		...(journal?.entries ?? []).flatMap(({ body, time }) => {
			if (body.kind === "definition") return [];
			const h =
				body.kind === "event"
					? items.find((h) => h.id === body.habit)
					: undefined;
			return [
				{
					time,
					source: "Diário",
					href: `/journal?day=${day}`,
					label:
						body.kind === "checkin"
							? "Check-in" +
								(body.energy != null ? ` · energia ${body.energy}/10` : "")
							: (h?.name ?? "Hábito") +
								" · " +
								(typeof body.value === "boolean"
									? body.value
										? "Sim"
										: "Não"
									: body.value) +
								" " +
								(h?.unit ?? ""),
				},
			];
		}),
	]
		.sort((a, b) => (a.time ?? "99").localeCompare(b.time ?? "99"))
		.map((item) => {
			const key = JSON.stringify([item.source, item.time, item.label]);
			const count = occurrences.get(key) ?? 0;
			occurrences.set(key, count + 1);
			return { ...item, key: `${key}#${count}` };
		});
	async function add(kind: "water" | "creatine", value: number) {
		if (busy) return;
		setBusy(true);
		setNotice("");
		const body =
			retry?.kind === kind
				? retry.body
				: JSON.stringify({
						kind,
						id: crypto.randomUUID(),
						previous: 0,
						value: {
							amount: value,
							day,
							time: clockTime(new Date(), data.zone),
						},
					});
		try {
			const response = await fetch("/api/nutrition", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body,
			});
			if (!response.ok) throw Error();
			setRetry(null);
			setAmount("");
			setNotice(kind === "water" ? "Água registrada." : "Creatina registrada.");
			refresh((r) => r + 1);
		} catch {
			setRetry({ kind, body });
			setNotice(
				"Sem confirmação. Tente novamente para verificar o mesmo registro.",
			);
		} finally {
			setBusy(false);
		}
	}
	return (
		<>
			<div className="pair">
				<section className="tile flowBox">
					<a className="bar" href={`/nutricao?day=${day}`}>
						<h2>Nutrição</h2>
						<Icon name="right" />
					</a>
					<p>
						{food === null
							? "Diário alimentar indisponível"
							: !food
								? "Carregando…"
								: meals.length
									? meals.map((m) => m.name).join(" · ")
									: "Nenhuma refeição neste dia"}
					</p>
					<div className="foodProgress">
						{totals.map(({ key, amount, missing }) => {
							const goal = key === "kcal" ? goals?.caloriesKcal : goals?.[key];
							return (
								<div key={key}>
									<small>
										{
											{
												kcal: "Energia",
												protein: "Proteína",
												carbs: "Carboidratos",
												fat: "Gorduras",
											}[key]
										}
									</small>
									<strong>
										{format(amount, key === "kcal" ? " kcal" : " g")}
										{missing ? "*" : ""}
									</strong>
									{!!goal && (
										<>
											<progress
												value={amount ?? undefined}
												max={goal}
												aria-label={key}
											/>{" "}
											<small>Meta {goal}</small>
										</>
									)}
								</div>
							);
						})}
					</div>
					{totals.some((m) => m.missing > 0) && (
						<small>* Composição parcial</small>
					)}
					<div className="measureRow">
						<span>Água · {format(total("water"), " mL")}</span>
						<small>
							Meta{" "}
							{format(food?.waterGoal?.amount ?? goals?.waterMl ?? null, " mL")}
						</small>
					</div>
					<div className="measureRow">
						<span>Creatina · {format(total("creatine"), " g", 1)}</span>
						<small>Meta {format(goals?.creatineG ?? null, " g", 1)}</small>
					</div>
					{day === data.today && food?.tools && food.canSave && (
						<form
							className="quickIntake"
							onSubmit={(e) => {
								e.preventDefault();
								void add("creatine", Number(amount));
							}}
						>
							<button
								type="button"
								disabled={busy || (!!retry && retry.kind !== "water")}
								onClick={() =>
									void add("water", food.waterGoal?.shortcuts?.[0] ?? 250)
								}
							>
								+ {food.waterGoal?.shortcuts?.[0] ?? 250} mL
							</button>
							<input
								aria-label="Creatina em gramas"
								value={amount}
								placeholder="g"
								type="number"
								step="0.1"
								min={0}
								max={100}
								required
								onChange={(e) => setAmount(e.target.value)}
							/>
							<button
								type="submit"
								disabled={busy || (!!retry && retry.kind !== "creatine")}
							>
								+ Creatina
							</button>
						</form>
					)}
					{notice && <p role="status">{notice}</p>}
				</section>
				<section className="tile flowBox">
					<a href={`/treinos?day=${day}#musculos`} className="bar">
						<h2>Prontidão muscular</h2>
						<Icon name="right" />
					</a>
					<p>Estimativa de {day} · séries dos últimos 7 dias</p>
					{muscles.map((m) => (
						<div key={m.name} className="measureRow">
							<span>{m.name}</span>
							<small>{format(m.sets, " séries", 1)}</small>
							<strong>{format(m.readiness, "%")}</strong>
						</div>
					))}
					{!muscles.length && (
						<p>
							{training === undefined
								? "Carregando…"
								: training === null
									? "Treinos indisponíveis"
									: "Sem estímulos musculares mapeados."}
						</p>
					)}
					<a className="textBtn" href="/treinos">
						{plan ? `${plan.day} · ${plan.title}` : "Planejar treino"} ↗
					</a>
				</section>
			</div>
			<section className="tile flowBox">
				<a className="bar" href={`/journal?day=${day}`}>
					<h2>Linha do tempo</h2>
					<Icon name="right" />
				</a>
				{timeline.map((item) => (
					<a key={item.key} className="eventLine" href={item.href}>
						<time>{item.time ?? "—"}</time>
						<span>{item.label}</span>
						<small>{item.source}</small>
					</a>
				))}
				{!timeline.length && (
					<p>
						{journal === undefined
							? "Carregando eventos…"
							: journal === null
								? "Diário indisponível."
								: "Nenhum evento registrado para este dia."}
					</p>
				)}
			</section>
		</>
	);
}
