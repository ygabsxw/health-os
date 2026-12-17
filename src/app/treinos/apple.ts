import { SaxesParser } from "saxes";
import type { Imported } from "@/validation/training";

function timestamp(value: string | undefined) {
	const iso = value
		?.trim()
		.replace(" ", "T")
		.replace(/ ([+-]\d\d)(\d\d)$/, "$1:$2");
	if (!iso || !/(Z|[+-]\d\d:\d\d)$/.test(iso)) return null;
	const date = new Date(iso);
	return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export async function appleWorkouts(file: Blob): Promise<Imported[]> {
	if (file.size > 512 * 1024 * 1024) throw Error("size");
	const parser = new SaxesParser();
	const activities = new Map<string, Omit<Imported, "key">>();
	let depth = 0;
	parser.on("doctype", (dtd) => {
		if (dtd.length > 65536 || /<!ENTITY|\b(SYSTEM|PUBLIC)\b|%/i.test(dtd))
			throw Error("doctype");
	});
	parser.on("closetag", () => {
		depth--;
	});
	parser.on("opentag", ({ name, attributes }) => {
		depth++;
		if (depth > 48 || (depth === 1 && name !== "HealthData"))
			throw Error("xml");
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
				: "Atividade Apple Saúde";
		const identity = JSON.stringify([
			begins,
			ends,
			category,
			attributes.sourceName ?? "",
		]);
		if (activities.size >= 20000 && !activities.has(identity))
			throw Error("workout_limit");
		activities.set(identity, {
			source: "apple",
			day: attributes.startDate?.slice(0, 10) ?? begins.slice(0, 10),
			start: begins,
			seconds,
			label,
			kind,
		});
	});
	const reader = file
		.stream()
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
		result.push({ ...item, key });
	}
	return result.sort((a, b) => (b.start ?? "").localeCompare(a.start ?? ""));
}
