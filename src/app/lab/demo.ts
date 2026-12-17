import { defaults, type Settings, shift } from "@/engines/contracts";
import { backfill } from "@/engines/daily";
import type { Entry } from "@/validation/checkin";

// Standalone synthetic inputs. Never post to storage or impersonate a provider.
export const demoSettings: Settings = {
	...defaults,
	maxHr: 190,
	restHr: 55,
	banister: "first",
	references: { edwards: 100, exponential: 150, banister: 85 },
};
export function demo(
	from: string,
	to: string,
	c: Settings,
	checkin?: Entry,
	openDay?: string,
) {
	const rows = [];
	for (let day = shift(from, -30); day <= to; day = shift(day, 1)) {
		const t = Date.parse(day) / 86400000;
		const wave = Math.sin(t * 0.8);
		const minutes = 435 + Math.round(wave * 50);
		const wake = new Date(
			Date.parse(day) + 36000000 + Math.round(40 * wave) * 60000,
		);
		const deep = Math.round(minutes * 0.18),
			rem = Math.round(minutes * 0.23);
		const today = checkin?.day === day ? checkin : null;
		rows.push({
			source: "synthetic",
			availableAt: `${day}T16:00:00Z`,
			input: {
				day,
				rmssdMs: 48 + 8 * wave,
				rhr: 56 + Math.sin(t) * 4,
				sleep: minutes,
				light: minutes - deep - rem,
				rem,
				deep,
				awake: 510 - minutes,
				waso: 12,
				start: new Date(wake.getTime() - 510 * 60000).toISOString(),
				wake: wake.toISOString(),
				freeDay: [0, 6].includes(wake.getUTCDay()),
				inBed: 510,
				nap: 15,
				priorStrain: 10,
				energy: today?.energy ?? (openDay === day ? undefined : 7),
				fatigue: today?.fatigue ?? (openDay === day ? undefined : 4),
				respiration: 14 + wave,
				sessions: [
					{
						durationSeconds: 1800,
						rpe: 6,
						samples: Array.from({ length: 181 }, (_, i) => ({
							second: i * 10,
							bpm: 135 + Math.round(15 * Math.sin(i / 20) + wave * 12),
						})),
					},
				],
			},
		});
	}
	return backfill(rows, from, to, `${to}T23:59:59Z`, "UTC", c).map(
		({ day, recovery, sleep, load, version }) => ({
			day,
			recovery,
			sleep,
			load,
			version,
		}),
	);
}
