import { authClient, clearSession } from "@/server/auth";
import { trustedRequest } from "@/server/security";
export async function POST(req: Request) {
	if (!trustedRequest(req)) return new Response(null, { status: 403 });
	let revoked = false;
	try {
		const auth = authClient();
		if (auth) revoked = !(await auth.signOut()).error;
	} catch {}
	await clearSession();
	return new Response(null, {
		status: 303,
		headers: {
			Location: revoked ? "/" : "/?logout=local",
			"Clear-Site-Data": '"cache", "storage"',
			"Cache-Control": "no-store",
		},
	});
}
