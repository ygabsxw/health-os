import { sessionOwner } from "@/server/auth";

export async function GET() {
	const owner = await sessionOwner().catch(() => null);
	return new Response(null, {
		status: owner ? 204 : 401,
		headers: { "Cache-Control": "private, no-store" },
	});
}
