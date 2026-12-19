import { SaxesParser } from "saxes";
import { healthXml } from "../../integrations/health-zip.ts";
import { type Imported, imported } from "../../validation/training.ts";

export function timestamp(value: string | undefined) {
	const iso = value
		?.trim()
		.replace(" ", "T")
		.replace(/ ([+-]\d\d)(\d\d)$/, "$1:$2");
	if (!iso || !/(Z|[+-]\d\d:\d\d)$/.test(iso)) return null;
	const date = new Date(iso);
	return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export async function appleWorkouts(file: Blob): Promise<Imported[]> {
	const limit = 512 * 1024 * 1024;
	if (file.size > limit) throw Error("size");
	const magic = new Uint8Array(await file.slice(0, 2).arrayBuffer());
	const stream =
		magic[0] === 80 && magic[1] === 75
			? await healthXml(file, limit)
			: file.stream();
	let current: Omit<Imported, "key"> | undefined;
	const parser = new SaxesParser();
	const activities = new Map<string, Omit<Imported, "key">>();
	let depth = 0;
	parser.on("doctype", (dtd) => {
		if (dtd.length > 65536 || /<!ENTITY|\b(SYSTEM|PUBLIC)\b|%/i.test(dtd))
			throw Error("doctype");
	});
	parser.on("closetag", () => {
		if (depth === 2) current = undefined;
		depth--;
	});
	parser.on("opentag", ({ name, attributes }) => {
		depth++;
		if (depth > 48 || (depth === 1 && name !== "HealthData"))
			throw Error("xml");
		if (depth === 3 && current && name === "WorkoutStatistics") {
			const n = Number(attributes.sum);
			if (
				attributes.type === "HKQuantityTypeIdentifierHeartRate" &&
				attributes.unit === "count/min"
			) {
				const avg = Number(attributes.average),
					max = Number(attributes.maximum);
				if (avg > 0 && avg <= 300) current.avgHr = avg;
				if (max > 0 && max <= 300) current.maxHr = max;
			}
			if (
				attributes.type === "HKQuantityTypeIdentifierActiveEnergyBurned" &&
				attributes.unit === "kcal" &&
				n >= 0 &&
				n <= 1e5
			)
				current.calories = n;
			if (
				/^HKQuantityTypeIdentifierDistance/.test(attributes.type ?? "") &&
				(attributes.unit === "m" || attributes.unit === "km")
			) {
				const meters = n * (attributes.unit === "km" ? 1000 : 1);
				if (meters >= 0 && meters <= 1e7) current.distanceM = meters;
			}
		}
		if (depth !== 2 || name !== "Workout") return;
		const begins = timestamp(attributes.startDate),
			ends = timestamp(attributes.endDate);
		if (!begins || !ends) return;
		const seconds = (Date.parse(ends) - Date.parse(begins)) / 1000;
		if (seconds <= 0 || seconds > 86400 || Date.parse(ends) > Date.now())
			return;
		const category =
			attributes.workoutActivityType?.replace(/^HKWorkoutActivityType/, "") ??
			"";
		const kind =
			category === "TraditionalStrengthTraining" ||
			category === "FunctionalStrengthTraining"
				? "strength"
				: undefined;
		const label = kind
			? "Treino de força"
			: category === "MartialArts"
				? "Artes marciais"
				: category === "Running"
					? "Corrida"
					: category === "Walking"
						? "Caminhada"
						: category === "Cycling"
							? "Ciclismo"
							: "Atividade Apple Saúde";
		const identity = JSON.stringify([
			begins,
			ends,
			category,
			attributes.sourceName ?? "",
		]);
		if (activities.size >= 20000 && !activities.has(identity))
			throw Error("workout_limit");
		current = {
			source: "apple",
			day: attributes.startDate?.slice(0, 10) ?? begins.slice(0, 10),
			start: begins,
			seconds,
			label,
			kind,
		};
		const duration =
			Number(attributes.duration) *
			(attributes.durationUnit === "min"
				? 60
				: attributes.durationUnit === "s"
					? 1
					: NaN);
		if (duration > 0 && duration <= seconds) current.activeSeconds = duration;
		activities.set(identity, current);
	});
	const reader = stream
		.pipeThrough(new TextDecoderStream("utf-8", { fatal: true }))
		.getReader();
	try {
		for (;;) {
			const chunk = await reader.read();
			if (chunk.done) break;
			parser.write(chunk.value);
		}
		parser.close();
	} finally {
		await reader.cancel().catch(() => {});
		reader.releaseLock();
	}
	const result: Imported[] = [];
	for (const [identity, item] of activities) {
		const bytes = await crypto.subtle.digest(
			"SHA-256",
			new TextEncoder().encode(identity),
		);
		const key = Array.from(new Uint8Array(bytes), (n) =>
			n.toString(16).padStart(2, "0"),
		).join("");
		result.push(imported.parse({ ...item, key }));
	}
	return result.sort((a, b) => (b.start ?? "").localeCompare(a.start ?? ""));
}
