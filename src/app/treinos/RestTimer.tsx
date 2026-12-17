"use client";
import { useEffect, useState } from "react";
export function RestTimer() {
	const [until, setUntil] = useState(0);
	const [left, setLeft] = useState(0);
	useEffect(() => {
		if (!until) return;
		const timer = window.setInterval(() => {
			const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
			setLeft(seconds);
			if (!seconds) setUntil(0);
		}, 250);
		return () => window.clearInterval(timer);
	}, [until]);
	return (
		<div className="actions">
			<button
				type="button"
				onClick={() => {
					setUntil(Date.now() + 90000);
					setLeft(90);
				}}
			>
				Descanso de 90 s
			</button>
			{left > 0 && (
				<button
					type="button"
					onClick={() => {
						setUntil(0);
						setLeft(0);
					}}
				>
					{left} s · parar
				</button>
			)}
		</div>
	);
}
