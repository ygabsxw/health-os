import type { GarminDaySummary, Status } from "../db/records.ts";
import type { Entry } from "../validation/checkin.ts";
import type { Selection } from "./contracts.ts";
import type { Result } from "./daily.ts";

export function summarize(
	row: Omit<Result, "inputs">,
	models: Selection,
	checkin: Entry | null,
	garmin: GarminDaySummary | null = null,
) {
	const { day, recovery, sleep, load } = row;
	const cardio = load[models.load];
	const score = sleep[models.sleep];
	return {
		day,
		checkin,
		garmin,
		recovery: recovery[models.recovery],
		load: cardio,
		strain: cardio.strain,
		sleep: {
			score,
			minutes: sleep.minutes,
			target: score.target,
			deep: sleep.deep,
			light: sleep.light,
			rem: sleep.rem,
			awake: sleep.awake,
			efficiency: sleep.efficiency,
			waso: sleep.waso,
			inBed: sleep.inBed,
			nap: sleep.nap,
			debt: sleep.debt,
			schedule: sleep.schedule,
			start: sleep.start,
			wake: sleep.wake,
		},
	};
}
export type Daily = ReturnType<typeof summarize>;
export type Overview = {
	today: string;
	zone: string;
	at: string;
	models: Selection;
	days: Daily[];
	sources: Status[];
	battery: { charged: number | null; drained: number | null } | null;
	persistence: "enabled" | "blocked" | "migration" | "demo";
	garminEnabled: boolean;
	autoSync: boolean;
};
