"use client";

import { useState } from "react";
import { evaluateExperiment, experimentDays } from "@/engines/calibration";
import {
	type Experiment,
	experiment as schema,
} from "@/validation/calibration";

export function Experiments({
	experiment,
	today,
	update,
}: {
	experiment: Experiment | null;
	today: string;
	update: (experiment: Experiment | null) => void;
}) {
	const [status, setStatus] = useState("");
	if (!experiment)
		return (
			<section>
				<h2>Planejar um experimento A/B</h2>
				<p>
					Escolha duas condições para comparar em si mesmo, um desfecho e o
					período de observação. Cada par usa um bloco de cada condição.
				</p>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						const form = new FormData(e.currentTarget);
						const count = Number(form.get("pairs"));
						if (!Number.isInteger(count) || count < 3 || count > 12) return;
						const order: ("AB" | "BA")[] = Array.from(
							{ length: count },
							(_, index) => (index % 2 === 0 ? "AB" : "BA"),
						);
						if (
							count % 2 &&
							(crypto.getRandomValues(new Uint8Array(1))[0] ?? 0) % 2 === 1
						)
							order[0] = "BA";
						for (let index = count - 1; index > 0; index--) {
							const draw = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
							const target = draw % (index + 1);
							const a = order[index],
								b = order[target];
							if (a && b) {
								order[index] = b;
								order[target] = a;
							}
						}
						const parsed = schema.safeParse({
							title: form.get("title"),
							a: form.get("a"),
							b: form.get("b"),
							outcome: form.get("outcome"),
							start: form.get("start"),
							duration: Number(form.get("duration")),
							washout: Number(form.get("washout")),
							orders: order,
							values: {},
						});
						if (!parsed.success || parsed.data.start < today) {
							setStatus(
								"Escolha condições diferentes e comece hoje ou em data futura.",
							);
							return;
						}
						update(parsed.data);
						setStatus("");
					}}
				>
					<div className="controls">
						<label>
							Título
							<input name="title" maxLength={120} required />
						</label>
						<label>
							Condição A<input name="a" maxLength={120} required />
						</label>
						<label>
							Condição B<input name="b" maxLength={120} required />
						</label>
						<label>
							Desfecho (escala 0–10)
							<input name="outcome" maxLength={120} required />
						</label>
						<label>
							Início
							<input
								name="start"
								type="date"
								min={today}
								defaultValue={today}
								required
							/>
						</label>
						<label>
							Dias por bloco
							<input
								name="duration"
								type="number"
								min="1"
								max="14"
								defaultValue="2"
								required
							/>
						</label>
						<label>
							Intervalo entre blocos (dias)
							<input
								name="washout"
								type="number"
								min="0"
								max="14"
								defaultValue="0"
								required
							/>
						</label>
						<label>
							Número de pares
							<input
								name="pairs"
								type="number"
								min="3"
								max="12"
								defaultValue="4"
								required
							/>
						</label>
					</div>
					<button className="primary" type="submit">
						Sortear sequência e iniciar plano
					</button>
					<p role="status">{status}</p>
				</form>
			</section>
		);
	const blocks = experimentDays(experiment);
	const evaluation = evaluateExperiment(experiment, today);
	const eligible = blocks.flatMap((block) =>
		block.days
			.filter((day) => day < today)
			.map((day) => ({ day, arm: block.arm })),
	);
	return (
		<section>
			<h2>{experiment.title}</h2>
			<p>
				A · {experiment.a} | B · {experiment.b} | Desfecho ·{" "}
				{experiment.outcome}
			</p>
			<div className="insights-table">
				<table>
					<thead>
						<tr>
							<th>Par</th>
							<th>Condição</th>
							<th>Datas do bloco</th>
							<th>Média</th>
						</tr>
					</thead>
					<tbody>
						{evaluation.blocks.map((block) => (
							<tr key={`${block.pair}-${block.arm}`}>
								<td>{block.pair + 1}</td>
								<td>{block.arm}</td>
								<td>
									{block.days[0]} a {block.days.at(-1)}
								</td>
								<td>{block.mean?.toFixed(2) ?? "—"}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
			{eligible.length > 0 && (
				<form
					onSubmit={(e) => {
						e.preventDefault();
						const fields = new FormData(e.currentTarget);
						const day = String(fields.get("day")),
							score = Number(fields.get("score"));
						if (
							!eligible.some((item) => item.day === day) ||
							!Number.isFinite(score) ||
							score < 0 ||
							score > 10
						)
							return;
						update({
							...experiment,
							values: { ...experiment.values, [day]: score },
						});
						setStatus(
							"Observação registrada. Para corrigir, selecione o mesmo dia.",
						);
					}}
				>
					<div className="controls">
						<label>
							Dia e condição
							<select name="day">
								{eligible.map((item) => (
									<option key={item.day} value={item.day}>
										{item.day} · {item.arm}
										{experiment.values[item.day] === undefined
											? ""
											: ` · registrado ${experiment.values[item.day]}`}
									</option>
								))}
							</select>
						</label>
						<label>
							Valor observado (0–10)
							<input
								name="score"
								type="number"
								min="0"
								max="10"
								step="any"
								required
							/>
						</label>
					</div>
					<button className="primary" type="submit">
						Salvar observação
					</button>
				</form>
			)}
			<p role="status">{status}</p>
			<p>
				{evaluation.n} de {experiment.orders.length} pares completos.{" "}
				{evaluation.estimate === null
					? "O resumo exige três pares completos."
					: `Diferença média B − A: ${evaluation.estimate.toFixed(2)} pontos.`}
			</p>
			{evaluation.range && (
				<p>
					Faixa ao retirar um par por vez: {evaluation.range.min.toFixed(2)} a{" "}
					{evaluation.range.max.toFixed(2)} pontos.
				</p>
			)}
			<div className="actions">
				<button
					type="button"
					onClick={() => {
						update(null);
						setStatus("Experimento reiniciado.");
					}}
				>
					Reiniciar experimento
				</button>
			</div>
		</section>
	);
}
