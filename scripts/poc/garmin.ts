import { download } from "../../src/integrations/garmin.ts";

export { GarminDiagnostic, routes } from "../../src/integrations/garmin.ts";
// Only names from the fixed contract can leave the process. No values, IDs, dates or unknown keys.
export function presence(data: unknown, field: string): string {
	if (Array.isArray(data)) {
		if (!data.length) return "empty";
		if (!field) return "array";
		const states = new Set(data.map((item) => presence(item, field)));
		return states.size === 1 ? ([...states][0] ?? "empty") : "mixed";
	}
	if (data === null) return "null";
	if (!field) return typeof data;
	const [key, ...rest] = field.split(".");
	if (!key || typeof data !== "object" || !data || !Object.hasOwn(data, key))
		return "absent";
	return presence((data as Record<string, unknown>)[key], rest.join("."));
}

export async function probe(day: string, name: string, key: string) {
	const { tokenStatus, fields, response, exchanged } = await download(
		day,
		name,
		key,
	);
	const report = { tokenStatus, endpoint: name };
	if (response.data === undefined)
		return {
			...report,
			status: exchanged ? response.status : undefined,
			retryAfter: response.retryAfter,
			success: false,
		};
	return {
		...report,
		status: response.status,
		success: true,
		fields: Object.fromEntries(
			fields.split(" ").map((field) => [field, presence(response.data, field)]),
		),
	};
}
