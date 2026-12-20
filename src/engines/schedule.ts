import type { Day } from "./contracts.ts";

function minute(instant: number, formatter: Intl.DateTimeFormat) {
	const parts = formatter.formatToParts(instant);
	return (
		Number(parts.find((p) => p.type === "hour")?.value) * 60 +
		Number(parts.find((p) => p.type === "minute")?.value)
	);
}
// Midnight wraps. Compare on a 24-hour circle, including nights spanning DST.
function circularMean(values: number[]) {
	if (!values.length) return null;
	const angles = values.map((v) => (v * Math.PI) / 720);
	const x = angles.reduce((n, a) => n + Math.cos(a), 0);
	const y = angles.reduce((n, a) => n + Math.sin(a), 0);
	if (Math.hypot(x, y) < 1e-8) return null;
	return ((Math.atan2(y, x) * 720) / Math.PI + 1440) % 1440;
}
const distance = (a: number, b: number) =>
	Math.abs(((a - b + 2160) % 1440) - 720);
const clockFormatters = new Map<string, Intl.DateTimeFormat>();
export function schedule(days: Day[], zone: string) {
	let clock = clockFormatters.get(zone);
	if (!clock) {
		clock = new Intl.DateTimeFormat("en-GB", {
			timeZone: zone,
			hourCycle: "h23",
			hour: "2-digit",
			minute: "2-digit",
		});
		clockFormatters.set(zone, clock);
	}
	const all: number[] = [],
		free: number[] = [],
		fixed: number[] = [];
	for (const night of days) {
		if (!night.start || !night.wake) continue;
		const mid = minute(
			(Date.parse(night.start) + Date.parse(night.wake)) / 2,
			clock,
		);
		all.push(mid);
		if (night.freeDay === true) free.push(mid);
		if (night.freeDay === false) fixed.push(mid);
	}
	const center = circularMean(all),
		a = circularMean(free),
		b = circularMean(fixed);
	return {
		count: all.length,
		free: free.length,
		fixed: fixed.length,
		variability:
			all.length < 2 || center === null
				? null
				: Math.sqrt(
						all.reduce((n, v) => n + distance(v, center) ** 2, 0) / all.length,
					),
		socialJetlag: a === null || b === null ? null : distance(a, b),
	};
}
