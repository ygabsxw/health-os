import { useState } from "react";
import type { Session } from "@/engines/contracts";
import { halfHeartRate } from "@/engines/load";
import { roundStats } from "@/engines/training";
import type { Workout } from "@/validation/workouts";

type Trace = {
	session: Session;
	coverage: number;
	zones?: number[];
	trimp: number | null;
	strain: number | null;
	maxHr: number;
	estimated: boolean;
	reference: number;
};
export function SessionHR({ id, workout }: { id: string; workout?: Workout }) {
	const [trace, set] = useState<Trace>();
	const [status, tell] = useState("");
	const [steady, confirmSteady] = useState(false);
	const [aligned, align] = useState(false);
	if (!trace)
		return (
			<>
				<button
					type="button"
					className="text-link"
					onClick={async () => {
						try {
							tell("Carregando…");
							const response = await fetch("/api/workouts", {
								cache: "no-store",
								headers: { "X-Activity": id },
							});
							if (!response.ok) throw Error();
							set(await response.json());
						} catch {
							tell("Curva de FC não disponível. Confira a sincronização FIT.");
						}
					}}
				>
					Ver curva de FC e Strain
				</button>
				<p role="status">{status}</p>
			</>
		);
	const { durationSeconds, samples } = trace.session;
	const halves = !workout ? halfHeartRate(trace.session) : null;
	const x = (s: number) => (300 * s) / durationSeconds;
	const rounds =
		workout?.kind === "jiu" && aligned
			? roundStats(workout, trace.session)
			: [];
	return (
		<>
			<p>
				Garmin FIT · {Math.round(trace.coverage * 100)}% de cobertura do
				intervalo amostrado · FC máx. de referência {trace.maxHr} bpm{" "}
				{trace.estimated ? "(provisória)" : ""}
			</p>
			<p>
				Edwards {trace.trimp?.toFixed(1) ?? "—"} TRIMP · Strain{" "}
				{trace.strain?.toFixed(1) ?? "—"} / 21 · referência {trace.reference}{" "}
				TRIMP
			</p>
			<p>
				{trace.zones
					?.map((n, i) =>
						i
							? `Z${i} ${n.toFixed(1)} min`
							: `Abaixo de Z1 ${n.toFixed(1)} min`,
					)
					.join(" · ")}
			</p>
			{halves && (
				<details>
					<summary>Variação de FC em esforço contínuo</summary>
					<label>
						<input
							type="checkbox"
							checked={steady}
							onChange={(e) => confirmSteady(e.target.checked)}
						/>
						Confirmo que mantive esforço estável, sem intervalos ou rounds.
					</label>
					{steady && (
						<p>
							FC média da primeira e segunda metade · {halves.first.toFixed(1)}{" "}
							→ {halves.second.toFixed(1)} bpm · variação{" "}
							{halves.change.toFixed(1)}%. Comparação de FC sem ajuste por ritmo
							ou potência.
						</p>
					)}
				</details>
			)}
			{workout?.kind === "jiu" && workout.rounds.length > 0 && (
				<label>
					<input
						className="warmup"
						type="checkbox"
						checked={aligned}
						onChange={(e) => align(e.target.checked)}
					/>{" "}
					Confirmo que o início dos rounds foi marcado em relação à primeira
					amostra FIT. As faixas destacam os rounds e as pausas.
				</label>
			)}
			<svg
				viewBox="0 0 300 108"
				role="img"
				aria-label="Frequência cardíaca por tempo de sessão, até 300 bpm"
			>
				<title>FC em bpm</title>
				{rounds.map((r) => (
					<g key={r.start}>
						<rect
							x={x(r.start)}
							width={x(r.end - r.start)}
							height={105}
							fill="#64dfbd26"
						/>
						<rect
							x={x(r.end)}
							width={x(r.rest ?? 0)}
							height={105}
							fill="#e4b25a26"
						/>
					</g>
				))}
				<path
					stroke="var(--accent)"
					strokeWidth="1"
					fill="none"
					d={samples
						.map(({ second, bpm }, i) =>
							bpm === null
								? ""
								: (i && second - (samples[i - 1]?.second ?? 0) <= 30
										? "L"
										: "M") +
									x(second).toFixed(2) +
									" " +
									(104 - bpm / 3).toFixed(2),
						)
						.join(" ")}
				/>
			</svg>
			<p>0 – {Math.round(durationSeconds / 60)} min · escala de 0 a 300 bpm</p>
			{rounds.map((r) => (
				<p key={r.start}>
					{r.start}–{r.end} s · média {r.average ?? "—"} / pico {r.peak ?? "—"}{" "}
					bpm · queda em 60 s {r.hrr ?? "—"} bpm
				</p>
			))}
		</>
	);
}
