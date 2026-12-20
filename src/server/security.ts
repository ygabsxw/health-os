import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Query } from "../db/connection.ts";
import { isLoopbackHttp, requestOrigin } from "./local-origin.ts";

export class HttpError extends Error {
	readonly status: number;
	constructor(status: number) {
		super("request_denied");
		this.status = status;
	}
}
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const scopeSchema = z.enum(["apple", "garmin"]);
export type Scope = z.infer<typeof scopeSchema>;
export function authorize(
	session: { user: { id: string } } | null | undefined,
	owner: string | undefined,
) {
	if (
		!session?.user ||
		!z.uuid().safeParse(owner).success ||
		session.user.id !== owner
	)
		return null;
	return owner;
}
export function trustedOrigin(
	origin: string | null,
	expected = process.env.APP_ORIGIN,
) {
	if (!origin || origin !== expected) return false;
	try {
		const u = new URL(origin);
		return (
			origin === u.origin &&
			(u.protocol === "https:" ||
				["http://localhost:3000", "http://127.0.0.1:3000"].includes(origin))
		);
	} catch {
		return false;
	}
}

export function trustedRequest(request: Request) {
	const origin = request.headers.get("origin");
	if (process.env.NODE_ENV !== "development") return trustedOrigin(origin);
	const target = requestOrigin(request);
	return (
		target !== null &&
		origin === target &&
		(target.startsWith("https://") || isLoopbackHttp(target))
	);
}

// Operations CLI only. One active credential per scope after rotation.
export async function rotate(q: Query, owner: string, scope: Scope) {
	const token = randomBytes(32).toString("hex");
	await q(
		"UPDATE health.tokens SET revoked_at=now() WHERE owner_id=$1 AND scope=$2 AND revoked_at IS NULL",
		[owner, scope],
	);
	await q(
		"INSERT INTO health.tokens(owner_id,scope,digest,expires_at) VALUES($1,$2,$3,now()+interval '30 days')",
		[owner, scope, sha(token)],
	);
	return token;
}
export function bearer(req: Request) {
	const match = /^Bearer ([0-9a-f]{64})$/.exec(
		req.headers.get("authorization") ?? "",
	);
	if (!match?.[1]) throw new HttpError(401);
	return sha(match[1]);
}
export async function verify(q: Query, scope: Scope, digest: string) {
	const rows = await q<{ digest: string }>(
		"SELECT digest FROM health.tokens WHERE scope=$1 AND revoked_at IS NULL AND expires_at>clock_timestamp()",
		[scope],
	);
	const expected = Buffer.from(digest);
	if (!rows.some((row) => timingSafeEqual(expected, Buffer.from(row.digest))))
		throw new HttpError(401);
}
export function clientKey(req?: Request): string {
	if (!req) return "global";
	const cf = req.headers.get("cf-connecting-ip")?.trim();
	if (cf) return cf.slice(0, 64);
	const xff = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
	if (xff) return xff.slice(0, 64);
	return "global";
}
export function limiter(max: number) {
	const buckets = new Map<string, { start: number; count: number }>();
	return (key = "global") => {
		const now = Date.now();
		if (buckets.size > 256) {
			for (const [k, v] of buckets) {
				if (now - v.start >= 60000) buckets.delete(k);
			}
		}
		const bucket = buckets.get(key);
		if (!bucket || now - bucket.start >= 60000) {
			buckets.set(key, { start: now, count: 1 });
			return;
		}
		if (++bucket.count > max) throw new HttpError(429);
	};
}
