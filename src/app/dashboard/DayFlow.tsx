"use client";

import { useEffect, useId, useState } from "react";
import { dayEnd } from "@/engines/contracts";
import type { EnergyReport } from "@/engines/energy";
import { muscleSummary } from "@/engines/muscle";
import { sumPortions } from "@/engines/nutrition";
import type { Overview } from "@/engines/overview";
import { catalog, clockTime, type JournalData } from "@/validation/journal";
import type { NutritionLibrary } from "@/validation/nutrition";
import type { TrainingExtras } from "@/validation/training";
import type { Workout } from "@/validation/workouts";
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
function BatteryPreview({
	data,
	demo,
}: {
	data?: EnergyReport | null;
	demo: boolean;
}) {
	const fill = useId();
	const segments: { x: number; y: number }[][] = [];
	const y = (value: number) => 83 - (74 * value) / 100;
	if (demo) {
		const values = [
			32, 40, 47, 53, 63, 76, 78, 76, 74, 67, 62, 60, 61, 62, 61, 60, 59, 51,
			49, 54,
		];
		segments.push(
			values.map((value, index) => ({
				x: 4 + (312 * index) / (values.length - 1),
				y: y(value),
			})),
		);
	} else if (data) {
		const start = Date.parse(data.start);
		const span = Date.parse(data.end) - start;
		const x = (at: string) => 4 + (312 * (Date.parse(at) - start)) / span;
		let previous: number | undefined;
		for (const point of data[data.primary].points) {
			if (!segments.length || point.gap) {
				// A modeled interval resumes at its own start after a gap.
				segments.push(
					point.state !== "external" && previous !== undefined
						? [{ x: x(point.from), y: y(previous) }]
						: [],
				);
			}
			segments.at(-1)?.push({ x: x(point.at), y: y(point.value) });
			previous = point.value;
		}
	}
	if (!segments.length)
		return (
			<span className="noSeries">
				{data === undefined ? "" : "Sem leituras"}
			</span>
		);
	return (
		<svg
			className="spark large"
			role="img"
			aria-label="Energia ao longo do dia, de 0 a 100"
			viewBox="0 0 320 92"
			preserveAspectRatio="none"
		>
			<defs>
				<linearGradient
					id={fill}
					x2="0"
					y1="9"
					y2="83"
					gradientUnits="userSpaceOnUse"
				>
					<stop stopColor="currentColor" stopOpacity=".26" />
					<stop offset="1" stopColor="currentColor" stopOpacity="0" />
				</linearGradient>
			</defs>
			{[9, 46, 83].map((height) => (
				<path
					key={height}
					d={`M4 ${height}H316`}
					stroke="currentColor"
					opacity=".17"
					strokeDasharray="2 3"
				/>
			))}
			{segments.map((segment, index) => {
				const first = segment[0];
				const last = segment.at(-1);
				if (!first || !last) return null;
				const line = `M${segment.map(({ x, y }) => `${x} ${y}`).join("L")}`;
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: Segments are chronological and rebuilt together.
					<g key={index}>
						{segment.length > 1 && (
							<>
								<path d={`${line}V83H${first.x}Z`} fill={`url(#${fill})`} />
								<path
									d={line}
									fill="none"
									stroke="currentColor"
									strokeWidth="1.9"
									strokeLinecap="round"
									strokeLinejoin="round"
									vectorEffect="non-scaling-stroke"
								/>
							</>
						)}
						{(segment.length === 1 || index === segments.length - 1) && (
							<path
								d={`M${last.x} ${last.y}h0`}
								stroke="currentColor"
								strokeWidth="5"
								strokeLinecap="round"
								vectorEffect="non-scaling-stroke"
							/>
						)}
					</g>
				);
			})}
		</svg>
	);
}

export function Battery({ day, demo }: { day: string; demo: boolean }) {
	const data = useResource<EnergyReport>(
		demo ? null : `/api/energy?day=${day}`,
	);
	const curve = data?.[data.primary];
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
			<BatteryPreview data={data} demo={demo} />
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
							? curve.coverage < 0.6
								? "Dados parciais"
								: ""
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
	const plan = training?.plans
		?.filter((p) => p.day >= day && !p.done && !p.cancelled)
		.sort((a, b) => a.day.localeCompare(b.day))[0];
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
			{day === data.today && training && (training.draft || plan) && (
				<a
					className="upNext"
					href={training.draft ? "/treinos#retomar" : "/treinos#calendario"}
				>
					<Icon name="lift" />
					<span>
						<small>
							{training.draft
								? "Treino em andamento"
								: plan?.day === day
									? "Planejado para hoje"
									: `Próxima sessão · ${plan?.day}`}
						</small>
						<b>{training.draft ? "Retomar treino" : plan?.title}</b>
					</span>
					<Icon name="right" />
				</a>
			)}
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
					<a className="textBtn" href="/treinos#calendario">
						Planejar treino ↗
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
