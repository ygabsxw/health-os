import { z } from "zod";
import { workout } from "./workouts.ts";

export const imported = z.strictObject({
	source: z.enum(["apple", "garmin"]),
	key: z.string().min(1).max(120),
	day: z.iso.date(),
	start: z.iso.datetime({ offset: true }).optional(),
	seconds: z.number().positive().max(86400),
	label: z.string().trim().max(100),
	kind: z.enum(["strength", "jiu"]).optional(),
	avgHr: z.number().positive().max(300).optional(),
	distanceM: z.number().nonnegative().max(1e7).optional(),
});
export type Imported = z.infer<typeof imported>;
export const command = z.discriminatedUnion("category", [
	z.strictObject({
		category: z.literal("edit"),
		value: workout,
		previous: z.string().max(49152),
	}),
	z.strictObject({
		category: z.literal("template"),
		key: z.uuid(),
		value: z.strictObject({ name: z.string().trim().min(1).max(80), workout }),
	}),
	z.strictObject({
		category: z.literal("import"),
		value: imported.refine(
			(v) => v.source === "apple" && v.start !== undefined,
		),
	}),
	z.strictObject({
		category: z.literal("link"),
		key: z.string().min(1).max(128),
		value: z.uuid().nullable(),
	}),
]);
export type Command = z.infer<typeof command>;
export type Template = Extract<Command, { category: "template" }>["value"] & {
	key: string;
};
export type TrainingExtras = {
	extended: boolean;
	originals: Record<string, string>;
	templates: Template[];
	imports: Imported[];
	links: Record<string, string | null>;
};
export const importKey = (item: Imported) => `${item.source}:${item.key}`;
export function matches(
	item: Imported,
	session: z.infer<typeof workout>,
	localDay: string,
) {
	if (item.kind && item.kind !== session.kind) return false;
	if (!item.start)
		return (
			item.day === localDay &&
			Math.abs(item.seconds - session.minutes * 60) <=
				Math.max(60, item.seconds * 0.2)
		);
	const a = Date.parse(item.start),
		b = Date.parse(session.startedAt);
	const overlap =
		Math.min(a + item.seconds * 1000, b + session.minutes * 60000) -
		Math.max(a, b);
	return overlap > Math.max(item.seconds, session.minutes * 60) * 500;
}
