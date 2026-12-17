import { z } from "zod";
import { authClient } from "@/server/auth";
import { limiter, trustedRequest } from "@/server/security";
import { readBody } from "@/validation/batches";

const limit = limiter(5);
const inputSchema = z.union([
	z.strictObject({ email: z.email().max(254) }),
	z.strictObject({
		token: z.string().min(1).max(512),
		newPassword: z.string().min(12).max(128),
	}),
]);

export async function POST(request: Request) {
	const origin = request.headers.get("origin");
	if (!origin || !trustedRequest(request))
		return new Response(null, { status: 403 });
	try {
		limit();
	} catch {
		return new Response(null, { status: 429 });
	}
	try {
		const auth = authClient();
		if (!auth) return new Response(null, { status: 503 });
		const input = inputSchema.parse(await readBody(request, 2048));
		if ("email" in input) {
			const { error } = await auth.requestPasswordReset({
				email: input.email,
				redirectTo: new URL("/reset-password", origin).href,
			});
			// Keep the response uniform regardless of whether an account exists.
			if (error && error.status >= 500)
				return new Response(null, { status: 503 });
		} else {
			const { error } = await auth.resetPassword(input);
			if (error) return new Response(null, { status: 400 });
		}
		return new Response(null, { status: 204 });
	} catch {
		return new Response(null, { status: 400 });
	}
}
