"use client";
import { useState } from "react";
import { shift } from "@/engines/contracts";
import { displayAnswer, impact, type Target, targets } from "@/engines/journal";
import type { Habit, JournalData } from "@/validation/journal";
import { date, format } from "../dashboard/ui";

export function Impact({
	data,
	habit,
	day,
	go,
}: {
	data: JournalData;
	habit: Habit;
	day: string;
	go: (day: string) => void;
}) {
	const [target, setTarget] = useState<Target>("energy"),
		[lag, setLag] = useState(1),
		[weekday, setWeekday] = useState(""),
		[modality, setModality] = useState(""),
		[range, setRange] = useState(30),
		[start, setStart] = useState(shift(day, -29));
	const [threshold, setThreshold] = useState(
		habit.type === "time"
			? "12:00"
			: (habit.options?.[0] ??
					(habit.type === "text" ? "" : habit.type === "count" ? "2" : "1")),
	);
	const from = range ? shift(day, 1 - range) : start;
	const { a, b, delta, limited, events } = impact(data, habit, {
		from,
		to: day,
		target,
		lag,
		weekday,
		modality,
		threshold,
	});
	const bool = habit.type === "boolean",
		category = habit.type === "category" || habit.type === "text";
	const unit = targets[target][1];
	const fmt = (n: number | null) => format(n, unit, 1);
	return (
		<section className="jPanel">
			<div className="jRow">
				<h2>Histórico e impacto</h2>
				<a href="/lab/calibracao">Experimento A/B ↗</a>
			</div>
			<p>
				{habit.name} · {date(from, { day: "numeric", month: "short" })} a{" "}
				{date(day, { day: "numeric", month: "short" })}
			</p>
			<div className="jGrid">
				<label>
					Período
					<select
						value={range}
						onChange={(e) => setRange(Number(e.target.value))}
					>
						{[7, 30, 90, 0].map((n) => (
							<option key={n} value={n}>
								{n ? `${n} dias` : "Personalizado"}
							</option>
						))}
					</select>
				</label>
				{!range && (
					<label>
						Início
						<input
							type="date"
							min={shift(day, -89)}
							max={day}
							value={start}
							onChange={(e) => {
								if (e.target.validity.valid && e.target.value)
									setStart(e.target.value);
							}}
						/>
					</label>
				)}
				<label>
					Dia da semana
					<select value={weekday} onChange={(e) => setWeekday(e.target.value)}>
						<option value="">Todos</option>
						{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((v, i) => (
							<option key={v} value={i}>
								{v}
							</option>
						))}
					</select>
				</label>
				<label>
					Modalidade
					<select
						value={modality}
						onChange={(e) => setModality(e.target.value)}
					>
						<option value="">Todas</option>
						{[
							...new Set(
								data.links.flatMap((l) => (l.modality ? [l.modality] : [])),
							),
						].map((v) => (
							<option key={v}>{v}</option>
						))}
					</select>
				</label>
			</div>
			<details open={events.length > 0 && events.length <= 5}>
				<summary>
					{events.length} lançamentos · {new Set(events.map((e) => e.day)).size}{" "}
					dias com resposta
				</summary>
				{events.map((e) => (
					<button
						className="jHistory"
						key={e.entry.id}
						type="button"
						onClick={() => go(e.day)}
					>
						{date(e.day, { day: "numeric", month: "short" })} · {e.time}{" "}
						<strong>{displayAnswer(habit, e.value)}</strong>
					</button>
				))}
			</details>
			<div className="jGrid">
				<label>
					Comparar com
					<select
						value={target}
						onChange={(e) => setTarget(e.target.value as Target)}
					>
						{Object.entries(targets).map(([key, [name]]) => (
							<option value={key} key={key}>
								{name}
							</option>
						))}
					</select>
				</label>
				<label>
					Quando
					<select value={lag} onChange={(e) => setLag(Number(e.target.value))}>
						{[0, 1, 2, 3].map((n) => (
							<option value={n} key={n}>
								{n ? `+${n * 24}h` : "Mesmo dia"}
							</option>
						))}
					</select>
				</label>
				{!bool && (
					<label htmlFor="journal-limit">
						{category
							? "Resposta"
							: `Limite (${habit.unit ?? (habit.type === "duration" ? "min" : habit.type === "time" ? "hora" : habit.type === "scale" ? "/10" : "vezes")})`}
						{habit.options ? (
							<select
								id="journal-limit"
								value={threshold}
								onChange={(e) => setThreshold(e.target.value)}
							>
								{habit.options.map((v) => (
									<option key={v}>{v}</option>
								))}
							</select>
						) : (
							<input
								type={
									category ? "text" : habit.type === "time" ? "time" : "number"
								}
								id="journal-limit"
								value={threshold}
								onChange={(e) => setThreshold(e.target.value)}
							/>
						)}
					</label>
				)}
			</div>
			{threshold || bool ? (
				<>
					<div className="jResults">
						{[a, b].map((g, i) => (
							<div key={i === 0 ? "a" : "b"}>
								<small>
									{bool
										? i
											? "Não"
											: "Sim"
										: category
											? i
												? "Outras"
												: threshold
											: `${i ? "<" : "≥"} ${threshold}`}{" "}
									· {g.n} dias
								</small>
								<strong>{fmt(g.mean)}</strong>

								{!!g.n && (
									<details>
										<summary>Ver dias e variação</summary>
										<small>Desvio padrão {fmt(g.sd)}</small>
										{g.items.map((item) => (
											<button
												className="jHistory"
												key={item.day}
												type="button"
												onClick={() => go(item.day)}
											>
												{date(item.day, { day: "numeric", month: "short" })} ·{" "}
												{fmt(item.value)}
											</button>
										))}
									</details>
								)}
							</div>
						))}
					</div>
					<p>
						<strong>
							{limited
								? "Inconclusivo · menos de 5 dias por grupo"
								: "Diferença das médias"}
						</strong>
						{delta !== null && ` · ${delta > 0 ? "+" : ""}${fmt(delta)}`}
					</p>
				</>
			) : (
				<p>Informe a referência para comparar os grupos.</p>
			)}
			<details>
				<summary>Como comparamos os dias</summary>
				<p>
					Somamos quantidades, durações e ocorrências por dia. Para os demais
					campos usamos a última resposta. Só entram dias com hábito e resultado
					registrados no período. Usamos o fuso do seu perfil.
				</p>
			</details>
			<p>
				Associações não demonstram causa.{" "}
				{target === "recovery" &&
					"Recovery também pode incluir sono e check-in. Compare as medidas originais."}
			</p>
		</section>
	);
}
