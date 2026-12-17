import { z } from "zod";
// Exact synthetic fixture allowed in remote test mode.
export const synthetic = z.strictObject({
	schemaVersion: z.literal(1),
	batchId: z.literal("synthetic-001"),
	records: z.tuple([
		z.strictObject({
			metric: z.literal("heartRate"),
			start: z.literal("2000-01-01T12:00:00-03:00"),
			end: z.literal("2000-01-01T12:00:01-03:00"),
			value: z.literal(80),
			unit: z.literal("count/min"),
			source: z.literal("synthetic"),
		}),
	]),
});
