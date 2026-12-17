import { initial, shift } from "@/engines/contracts";
import { type Overview, summarize } from "@/engines/overview";
import type { Entry } from "@/validation/checkin";
import { demo, demoSettings } from "../lab/demo";

export function example(
	today: string,
	end: string,
	entry: Entry | null,
): Overview {
	const at = new Date().toISOString();
	const rows = demo(
		shift(end, -29),
		end,
		demoSettings,
		entry ?? undefined,
		today,
	);
	return {
		at,
		today,
		models: initial,
		persistence: "demo",
		garminEnabled: false,
		autoSync: false,
		zone: "America/Sao_Paulo",
		sources: [],
		battery: null,
		days: rows.map((row) =>
			summarize(
				row,
				initial,
				row.day === today
					? entry
					: {
							day: row.day,
							revision: 1,
							energy: 7,
							fatigue: 4,
							stress: 3,
							soreness: 2,
						},
			),
		),
	};
}
