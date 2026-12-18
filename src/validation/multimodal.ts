import { z } from "zod";

export const barcodeRequest = z.strictObject({
	code: z
		.string()
		.trim()
		.regex(/^\d{8,14}$/),
});
export type BarcodeRequest = z.infer<typeof barcodeRequest>;

export const photoRequest = z.strictObject({
	mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
	imageBase64: z
		.string()
		.trim()
		.min(32)
		.max(5_600_000)
		.regex(/^[A-Za-z0-9+/=]+$/),
	consentPhoto: z.literal(true),
});
export type PhotoRequest = z.infer<typeof photoRequest>;

export const photoModelOutput = z.strictObject({
	items: z
		.array(
			z.strictObject({
				name: z.string().trim().min(1).max(100),
				grams: z.number().finite().positive().max(3000),
				note: z.string().trim().max(120).optional(),
			}),
		)
		.min(1)
		.max(12),
});
export type PhotoModelOutput = z.infer<typeof photoModelOutput>;
