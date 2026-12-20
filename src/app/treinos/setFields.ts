export function number(fields: FormData, key: string) {
	const value = fields.get(key);
	return typeof value === "string" && value.trim() ? Number(value) : undefined;
}
export function optional(fields: FormData, key: string) {
	const value = fields.get(key);
	return typeof value === "string" && value.trim() ? value : undefined;
}

export function readSets(fields: FormData) {
	const sets = Array.from(
		{ length: fields.getAll("setIndex").length },
		(_, i) => ({
			exercise: String(fields.get(`exercise-${i}`)),
			reps: number(fields, `reps-${i}`),
			kg: number(fields, `kg-${i}`),
			rir: number(fields, `rir-${i}`),
			warmup: fields.has(`warmup-${i}`),
			muscle: optional(fields, `muscle-${i}`),
			secondary: optional(fields, `secondary-${i}`),
			coefficient: number(fields, `coefficient-${i}`),
			secondaryCoefficient: number(fields, `secondaryCoefficient-${i}`),
			stabilizer: optional(fields, `stabilizer-${i}`),
			side: optional(fields, `side-${i}`),
			rest: number(fields, `pause-${i}`),
			rpe: number(fields, `effort-${i}`),
		}),
	);
	const done = sets.filter((_, i) => fields.has(`done-${i}`));
	return done.length ? done : sets;
}
