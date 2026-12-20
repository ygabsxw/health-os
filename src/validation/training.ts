import { z } from "zod";
import { muscle, workout } from "./workouts.ts";

export const imported = z.strictObject({
	source: z.enum(["apple", "garmin", "fit", "gpx"]),
	key: z.string().min(1).max(120),
	day: z.iso.date(),
	start: z.iso.datetime({ offset: true }).optional(),
	seconds: z.number().positive().max(86400),
	label: z.string().trim().max(100),
	kind: z.enum(["strength", "jiu"]).optional(),
	avgHr: z.number().positive().max(300).optional(),
	maxHr: z.number().positive().max(300).optional(),
	calories: z.number().nonnegative().max(1e5).optional(),
	activeSeconds: z.number().nonnegative().max(86400).optional(),
	distanceM: z.number().nonnegative().max(1e7).optional(),
});
export type Imported = z.infer<typeof imported>;
const config = z.strictObject({
	model: z.enum(["exponential", "linear"]),
	groups: z.partialRecord(
		muscle,
		z.strictObject({
			halfLife: z.number().min(1).max(168),
			q: z.number().min(0.1).max(200),
			name: z.string().trim().min(1).max(50),
		}),
	),
	profiles: z
		.record(
			z
				.string()
				.regex(
					/^(gi|nogi)-(technique|sparring|competition|drills|mixed)$|^cardio$/,
				),
			z.array(muscle).max(24),
		)
		.optional(),
});
export type MuscleSettings = z.infer<typeof config>;
const plan = z.strictObject({
	day: z.iso.date(),
	kind: z.enum(["strength", "jiu", "cardio", "rest"]),
	title: z.string().trim().min(1).max(80),
	done: z.boolean(),
	template: z.uuid().optional(),
	minutes: z.int().min(1).max(720).optional(),
	cancelled: z.boolean().optional(),
});
export type Plan = z.infer<typeof plan> & { key: string };
const draft = z.strictObject({
	kind: z.enum(["strength", "jiu"]),
	rows: z.int().min(0).max(100),
	fields: z
		.array(
			z.tuple([
				z.string().regex(/^[a-zA-Z]+(-[0-9]{1,2})?$/),
				z.string().max(600),
			]),
		)
		.max(1400),
	started: z.number().nonnegative().optional(),
	active: z.number().nonnegative().optional(),
});
export type Draft = z.infer<typeof draft>;
export const command = z.discriminatedUnion("category", [
	z.strictObject({
		category: z.literal("settings"),
		key: z.literal("muscles-v1"),
		value: config,
	}),
	z.strictObject({ category: z.literal("plan"), key: z.uuid(), value: plan }),
	z.strictObject({
		category: z.literal("draft"),
		key: z.literal("current"),
		value: z.strictObject({ data: draft.nullable() }),
	}),
	z.strictObject({
		category: z.literal("classification"),
		key: z.string().regex(/^(garmin|apple|fit|gpx):.{1,120}$/),
		value: z.strictObject({ label: z.string().trim().min(1).max(80) }),
	}),

	z.strictObject({
		category: z.literal("edit"),
		value: workout,
		previous: z.string().max(49152),
	}),
	z.strictObject({
		category: z.literal("template"),
		key: z.uuid(),
		value: z.strictObject({
			name: z.string().trim().min(1).max(80),
			order: z.int().min(0).max(999).optional(),
			workout,
		}),
	}),
	z.strictObject({
		category: z.literal("import"),
		value: imported.refine(
			(v) =>
				v.source !== "garmin" &&
				v.start !== undefined &&
				(v.activeSeconds === undefined || v.activeSeconds <= v.seconds),
		),
	}),
	z.strictObject({
		category: z.literal("link"),
		key: z.string().min(1).max(128),
		value: z.uuid().nullable(),
	}),
	z.strictObject({
		category: z.literal("delete"),
		key: z.uuid(),
		value: z.strictObject({
			kind: z.enum(["workout", "template"]),
			deleted: z.literal(true),
		}),
	}),
]);
export type Command = z.infer<typeof command>;
export type Template = Extract<Command, { category: "template" }>["value"] & {
	key: string;
};
export type TrainingExtras = {
	extended: boolean;
	planning?: boolean;
	plans?: Plan[];
	settings?: MuscleSettings;
	draft?: Draft | null;
	labels?: Record<string, string>;
	feedback?: {
		day: string;
		at: string;
		muscles?: { muscle: string; soreness?: number; fatigue?: number }[];
	}[];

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

export function applyTrainingChange(
	extras: TrainingExtras,
	action: Exclude<Command, { category: "edit" | "import" | "link" | "delete" }>,
) {
	switch (action.category) {
		case "template":
			extras.templates = [
				...extras.templates.filter((t) => t.key !== action.key),
				{ ...action.value, key: action.key },
			].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
			break;
		case "plan":
			extras.plans = [
				...(extras.plans ?? []).filter((t) => t.key !== action.key),
				...(action.value.cancelled
					? []
					: [{ ...action.value, key: action.key }]),
			].sort((a, b) => a.day.localeCompare(b.day));
			break;
		case "draft":
			extras.draft = action.value.data;
			break;
		case "settings":
			extras.settings = action.value;
			break;
		case "classification":
			extras.labels = { ...extras.labels, [action.key]: action.value.label };
			break;
	}
}
