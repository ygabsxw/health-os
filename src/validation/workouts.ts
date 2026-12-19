import { z } from "zod";

const rating = z.number().min(0).max(10);
const session = {
	id: z.uuid(),
	startedAt: z.iso.datetime({ offset: true }),
	minutes: z.int().min(1).max(720),
	rpe: rating.optional(),
	notes: z.string().trim().max(600).optional(),
	activeSeconds: z.int().min(0).max(43200).optional(),
};
export const muscle = z.enum([
	"chest",
	"shoulders",
	"arms",
	"abs",
	"quads",
	"back",
	"glutes",
	"hamstrings",
	"calves",
	"frontDelts",
	"sideDelts",
	"rearDelts",
	"triceps",
	"biceps",
	"forearms",
	"lats",
	"traps",
	"lumbar",
	"adductors",
	"abductors",
]);
const strengthSet = z.strictObject({
	exercise: z.string().trim().min(1).max(80),
	reps: z.int().min(1).max(200),
	kg: z.number().min(0).max(1500),
	rir: z.int().min(0).max(10).optional(),
	warmup: z.boolean(),
	muscle: muscle.optional(),
	secondary: muscle.optional(),
	coefficient: z.number().min(0).max(1).optional(),
	secondaryCoefficient: z.number().min(0).max(1).optional(),
	stabilizer: muscle.optional(),
	side: z.enum(["both", "left", "right"]).optional(),
	rest: z.int().min(0).max(1800).optional(),
	rpe: rating.optional(),
});
const round = z.strictObject({
	seconds: z.int().min(1).max(1800),
	rest: z.int().min(0).max(1800).optional(),
});
export const workout = z
	.discriminatedUnion("kind", [
		z.strictObject({
			...session,
			kind: z.literal("strength"),
			sets: z.array(strengthSet).min(1).max(100),
		}),
		z.strictObject({
			...session,
			kind: z.literal("jiu"),
			gear: z.enum(["gi", "nogi"]),
			practice: z.enum([
				"technique",
				"sparring",
				"competition",
				"drills",
				"mixed",
			]),
			roundOffset: z.int().nonnegative().max(43200).optional(),
			rounds: z.array(round).max(50),
			regions: z.array(muscle).max(24).optional(),
			sensor: z.string().trim().max(60).optional(),
			signal: z.enum(["good", "partial", "poor"]).optional(),
		}),
	])
	.refine(
		(input) =>
			input.kind !== "jiu" ||
			(input.roundOffset ?? 0) +
				input.rounds.reduce(
					(total, r) => total + r.seconds + (r.rest ?? 0),
					0,
				) <=
				input.minutes * 60,
	)
	.refine(
		(input) =>
			input.activeSeconds === undefined ||
			input.activeSeconds <= input.minutes * 60,
	);

export type Workout = z.infer<typeof workout>;
export function totals(input: Workout) {
	return {
		srpe: input.rpe === undefined ? null : input.minutes * input.rpe,
		volume:
			input.kind === "strength"
				? input.sets.reduce(
						(total, set) => total + (set.warmup ? 0 : set.reps * set.kg),
						0,
					)
				: null,
	};
}
