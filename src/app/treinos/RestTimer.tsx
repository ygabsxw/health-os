"use client";
import { useEffect, useState } from "react";

export function RestTimer({
	until,
	setUntil,
}: {
	until: number;
	setUntil: (end: number) => void;
}) {
	const [now, setNow] = useState(Date.now);
	const [finished, finish] = useState(false);
	useEffect(() => {
		if (!until) return;
		finish(false);
		function update() {
			const current = Date.now();
			setNow(current);
			if (current >= until) {
				finish(true);
				navigator.vibrate?.([150, 80, 150]);
				setUntil(0);
			}
		}
		update();
		const timer = window.setInterval(update, 500);
		return () => window.clearInterval(timer);
	}, [until, setUntil]);
	useEffect(() => {
		if (!finished) return;
		const id = window.setTimeout(() => finish(false), 5000);
		return () => window.clearTimeout(id);
	}, [finished]);
	const left = Math.max(0, Math.ceil((until - now) / 1000));
	return until ? (
		<div className="restActive">
			<span role="timer">
				Descanso{" "}
				<b>
					{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
				</b>
			</span>
			<button
				type="button"
				aria-label="Diminuir 15 segundos"
				onClick={() => setUntil(until - 15000)}
			>
				−15
			</button>
			<button type="button" onClick={() => setUntil(until + 15000)}>
				+15 s
			</button>
			<button type="button" onClick={() => setUntil(0)}>
				Pular
			</button>
		</div>
	) : (
		<div className="restOptions">
			{finished && <strong role="status">Descanso concluído</strong>}
			<details>
				<summary>Descanso</summary>
				{[60, 90, 120, 180].map((s) => (
					<button
						key={s}
						type="button"
						className="restManual"
						onClick={() => setUntil(Date.now() + s * 1000)}
					>
						{s} s
					</button>
				))}
			</details>
		</div>
	);
}
