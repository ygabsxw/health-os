import { useId } from "react";
import type { Daily } from "@/engines/overview";

const paths = {
	voice: "M2 10v4m4-8v12m4-15v18m4-14v10m4-12v14m4-9v4",
	barcode: "M3 5v14m3-14v10m3-10v14m4-14v14m3-14v10m2-10v10m3-10v14",
	photo:
		"M3 7h4l2-3h6l2 3h4q1 0 1 1v11H2V8q0-1 1-1ZM8 13a4 4 0 1 0 8 0 4 4 0 1 0-8 0",

	plus: "M12 5v14M5 12h14",
	coach: "M10 3Q10 12 2 12Q10 12 10 21Q10 12 18 12Q10 12 10 3ZM19 2v6m-3-3h6",
	water: "M12 2Q5 11 5 15a7 7 0 0 0 14 0Q19 11 12 2ZM8.5 15q0 3 3.5 3.5",
	more: "M4 12h.1M12 12h.1M20 12h.1",
	journal: "M5 4a2 2 0 0 1 2-2h12v16H7a2 2 0 0 0 0 4h12M5 4v16M9 7h6M9 11h4",
	food: "M4 3v5q0 3 3 3t3-3V3 M7 3v18 M19 21V3q-5 4-5 11h5",
	lift: "M2 10v4m3-8v12m3-9v6m0-3h8m0-3v6m3-9v12m3-8v4",
	trend: "M3 4v16h18 M6 14l5-6 4 3 6-7",
	gear: "M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M12 2v2m0 16v2M2 12h2m16 0h2",
	pulse: "M1 12h5l3-8 4 16 3-11 2 3h5",
	today: "M2 18h20M5 15a7 7 0 0 1 14 0M12 2v3M3 6l2 2m16-2-2 2M9 21h6",
	sleep: "M20.8 14A9 9 0 0 1 10 3.2a9 9 0 1 0 10.8 10.8Z M18 2v5m-2.5-2.5h5",
	calendar:
		"M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Z M7 3v4m10-4v4M3 10h18 M8 14h1m3 0h1m3 0h1M8 17h1m3 0h1",
	check: "M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M8 12l3 3 5-6",
	sync: "M3 9a9 9 0 0 1 16-3l2 3m0-5v5h-5M21 15a9 9 0 0 1-16 3l-2-3m0 5v-5h5",
	lab: "M9 3h6m-5 0v7L4 20q0 1 2 1h12q2 0 2-1l-6-10V3M8 14h8",
	logout: "M9 4H4v16h5m-1-8h13m-5-5 5 5-5 5",
	right: "M9 5l7 7-7 7",
	left: "M15 5l-7 7 7 7",
	bolt: "M14 2 4 14h7l-1 8L20 9h-7z",
	heart: "M12 21 4 13C-3 5 7 0 12 7 17 0 27 5 20 13Z",
	sun: "M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0 M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5M18.5 18.5 20 20M4 20l1.5-1.5M18.5 5.5 20 4",
	play: "M6 4v16l14-8Z",
	close: "M5 5l14 14M5 19 19 5",
	down: "M5 9l7 7 7-7",
	arrow: "M4 12h16m-6-6 6 6-6 6",
};
export function Icon({
	name,
	size = 20,
}: {
	name: keyof typeof paths;
	size?: number;
}) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.8"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			<path d={paths[name]} />
		</svg>
	);
}
export const format = (n: number | null, unit = "", digits = 0) =>
	n === null
		? "—"
		: n.toLocaleString("pt-BR", { maximumFractionDigits: digits }) + unit;
export function duration(n: number | null) {
	if (n === null) return "—";
	const total = Math.round(n);
	return total < 60
		? `${total} min`
		: `${Math.floor(total / 60)}h ${String(total % 60).padStart(2, "0")}min`;
}
export function date(
	day: string,
	options: Intl.DateTimeFormatOptions = {
		day: "numeric",
		month: "long",
		weekday: "long",
	},
) {
	return new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-BR", {
		...options,
		timeZone: "UTC",
	});
}
export function clock(at: string | null, zone: string) {
	return at
		? new Date(at).toLocaleTimeString("pt-BR", {
				hour: "2-digit",
				minute: "2-digit",
				timeZone: zone,
			})
		: "—";
}
export function Ring({
	value,
	max,
	unit,
}: {
	value: number | null;
	max: number;
	unit: string;
}) {
	const gradient = useId();
	return (
		<div className="dial">
			<svg viewBox="0 0 132 132" aria-hidden="true">
				<defs>
					<linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
						<stop stopColor="currentColor" />
						<stop offset="1" stopColor="currentColor" stopOpacity=".52" />
					</linearGradient>
				</defs>
				<circle
					cx="66"
					cy="66"
					r="58"
					fill="none"
					stroke="currentColor"
					opacity=".13"
					strokeWidth="9"
				/>
				<circle
					cx="66"
					cy="66"
					r="47"
					fill="none"
					stroke="currentColor"
					opacity=".48"
					strokeWidth="3"
					pathLength="120"
					strokeDasharray=".35 1.65"
				/>
				{value !== null && value > 0 && (
					<circle
						cx="66"
						cy="66"
						r="58"
						fill="none"
						stroke={`url(#${gradient})`}
						pathLength="100"
						strokeWidth="9"
						strokeLinecap="round"
						strokeDasharray={`${(100 * value) / max} 100`}
						transform="rotate(-90 66 66)"
					/>
				)}
			</svg>
			<strong>
				{format(value, "", max === 21 ? 1 : 0)}
				{value !== null && <small>{unit}</small>}
			</strong>
		</div>
	);
}

export const indicators = {
	recovery: "Recuperação",
	sleep: "Sono",
	strain: "Strain",
} as const;
export type Indicator = keyof typeof indicators;
export function read(d: Daily, k: Indicator) {
	return k === "recovery"
		? d.recovery.value
		: k === "sleep"
			? d.sleep.score.value
			: d.strain;
}
export function Trend({
	days,
	indicator,
	open,
}: {
	days: Daily[];
	indicator: Indicator;
	open: (day: string) => void;
}) {
	const areaId = useId();
	const values = days.map((d) => read(d, indicator));
	const max = indicator === "strain" ? 21 : 100;
	const y = (v: number) => 126 - (v / max) * 112;
	const x = (i: number) => 34 + i * 68;
	const n = values.filter((v) => v !== null).length;
	return (
		<div className={`plot ${indicator}`}>
			{n === 0 ? (
				<p className="zero">Sem medições nesta semana</p>
			) : (
				<svg
					className="graph"
					viewBox="0 0 476 138"
					role="img"
					aria-label={`${indicators[indicator]}, ${n} dias com dados`}
				>
					<defs>
						<linearGradient id={areaId} x1="0" x2="0" y1="0" y2="1">
							<stop stopColor="currentColor" stopOpacity=".23" />
							<stop offset="1" stopColor="currentColor" stopOpacity="0" />
						</linearGradient>
					</defs>
					{[14, 42, 70, 98, 126].map((a) => (
						<path
							key={a}
							d={`M0 ${a}h476`}
							stroke="currentColor"
							opacity=".16"
							strokeDasharray="3 4"
						/>
					))}
					{values.map((v, i) => {
						const last = values[i - 1];
						if (v === null || last == null) return null;
						const line = `M${x(i - 1)} ${y(last)} C${x(i) - 34} ${y(last)} ${x(i) - 34} ${y(v)} ${x(i)} ${y(v)}`;
						return (
							<g key={x(i)}>
								<path
									d={`${line} V136 H${x(i - 1)}Z`}
									fill={`url(#${areaId})`}
								/>
								<path
									d={line}
									fill="none"
									stroke="currentColor"
									strokeWidth="3"
								/>
							</g>
						);
					})}
					{values.map((v, i) =>
						v !== null ? (
							<circle
								key={x(i)}
								cx={x(i)}
								cy={y(v)}
								r="4.5"
								fill="currentColor"
								stroke="var(--panel)"
								strokeWidth="2"
							/>
						) : null,
					)}
				</svg>
			)}
			<div className="axis">
				{days.map((d, i) => (
					<button
						type="button"
						key={d.day}
						onClick={() => open(d.day)}
						aria-label={`${date(d.day)} · ${format(values[i] ?? null, "", 1)}`}
					>
						<b>
							{format(
								values[i] ?? null,
								indicator === "sleep" ? "%" : "",
								indicator === "strain" ? 1 : 0,
							)}
						</b>
						{date(d.day, { weekday: "short" }).slice(0, 3)}
					</button>
				))}
			</div>
		</div>
	);
}
