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
	useEffect(() => {
		if (!until) return;
		function update() {
			const current = Date.now();
			setNow(current);
			if (current >= until) setUntil(0);
		}
		update();
		const timer = window.setInterval(update, 500);
		return () => window.clearInterval(timer);
	}, [until, setUntil]);
	const left = Math.max(0, Math.ceil((until - now) / 1000));
	return until ? (
		<div className="restActive">
			<span role="timer">
				Descanso{" "}
				<b>
					{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
				</b>
			</span>
			<button type="button" onClick={() => setUntil(until + 15000)}>
				+15 s
			</button>
			<button type="button" onClick={() => setUntil(0)}>
				Pular
			</button>
		</div>
	) : (
		<button
			type="button"
			className="restManual"
			onClick={() => setUntil(Date.now() + 90000)}
		>
			Descanso de 90 s
		</button>
	);
}
