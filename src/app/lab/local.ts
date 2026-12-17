import { z } from "zod";
import { daySchema, type Settings } from "@/engines/contracts";
import { backfill } from "@/engines/daily";

const fileSchema = z
	.array(
		z.strictObject({
			input: daySchema,
			availableAt: z.iso.datetime({ offset: true }),
			source: z.string().min(1).max(64),
		}),
	)
	.min(1)
	.max(366);

export async function simulateFile(
	file: Blob,
	from: string,
	to: string,
	asOf: string,
	zone: string,
	settings: Settings,
) {
	if (file.size > 4 * 1024 * 1024) throw Error("size");
	const snapshots = fileSchema.parse(JSON.parse(await file.text()));
	const keys = new Set(
		snapshots.map((s) => [s.input.day, Date.parse(s.availableAt)].join("/")),
	);
	if (keys.size !== snapshots.length) throw Error("ambiguous");
	return backfill(snapshots, from, to, asOf, zone, settings).map(
		({ day, recovery, sleep, load, version }) => ({
			day,
			recovery,
			sleep,
			load,
			version,
		}),
	);
}
