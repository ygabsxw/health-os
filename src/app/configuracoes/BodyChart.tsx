"use client";
import { useState } from "react";
import { shift } from "@/engines/contracts";
import type { BodyMeasurement } from "@/validation/settings";
import { Spark } from "../dashboard/Signals";

export function BodyChart({
	rows,
	today,
}: {
	rows: BodyMeasurement[];
	today: string;
}) {
	const [metric, setMetric] = useState("Peso"),
		[from, setFrom] = useState(shift(today, -89)),
		[end, setEnd] = useState(today),
		[smooth, setSmooth] = useState(false);
	const names = [
		"Peso",
		"Gordura",
		"Cintura",
		...new Set(
			rows.flatMap((m) => m.extra?.map((x) => x.name.toLowerCase()) ?? []),
		),
	];
	const unit = metric === "Peso" ? "kg" : metric === "Gordura" ? "%" : "cm";
	const byDay = new Map<string, number>();
	for (const m of rows) {
		const value =
			metric === "Peso"
				? m.weightKg
				: metric === "Gordura"
					? m.bodyFatPct
					: metric === "Cintura"
						? m.waistCm
						: m.extra?.find((x) => x.name.toLowerCase() === metric)?.cm;
		if (value != null && !byDay.has(m.measuredAt))
			byDay.set(m.measuredAt, value);
	}
	const count = 1 + (Date.parse(end) - Date.parse(from)) / 86400000;
	const days =
		count > 0 && count <= 366
			? Array.from({ length: count }, (_, i) => shift(from, i))
			: [];
	const points = days.map((day) => byDay.get(day) ?? null);
	const observed = points.filter((x) => x !== null);
	const series = smooth
		? days.map((_, i) => {
				const values = points
					.slice(Math.max(0, i - 6), i + 1)
					.filter((x) => x !== null);
				return values.length
					? values.reduce((a, b) => a + b, 0) / values.length
					: null;
			})
		: points;
	return (
		<div className="coach-stack">
			<h3>Evolução corporal</h3>
			<div className="actions">
				{[7, 30, 90, 365].map((n) => (
					<button
						type="button"
						key={n}
						onClick={() => {
							setEnd(today);
							setFrom(shift(today, 1 - n));
						}}
					>
						{n} dias
					</button>
				))}
			</div>
			<div className="actions">
				<label>
					Indicador
					<select value={metric} onChange={(e) => setMetric(e.target.value)}>
						{names.map((x) => (
							<option key={x}>{x}</option>
						))}
					</select>
				</label>
				<label>
					De
					<input
						type="date"
						max={end}
						value={from}
						onChange={(e) => setFrom(e.target.value)}
					/>
				</label>
				<label>
					Até
					<input
						type="date"
						min={from}
						max={today}
						value={end}
						onChange={(e) => setEnd(e.target.value)}
					/>
				</label>
			</div>
			<button
				type="button"
				aria-pressed={smooth}
				onClick={() => setSmooth(!smooth)}
			>
				{smooth ? "Média móvel de 7 dias" : "Medições diárias"} · alternar
			</button>
			{days.length ? (
				<>
					<div style={{ maxWidth: 660, color: "var(--accent, #46ba97)" }}>
						<Spark large values={series} label={metric} />
					</div>
					<p>
						Registro manual · última medição por dia · {observed.length} dias
						com dados
					</p>
					{!!observed.length && (
						<p>
							{observed[0]} → {observed.at(-1)} {unit} · média{" "}
							{(observed.reduce((a, b) => a + b, 0) / observed.length).toFixed(
								1,
							)}{" "}
							{unit}
						</p>
					)}
				</>
			) : (
				<p>Selecione um intervalo de até 366 dias.</p>
			)}
		</div>
	);
}
