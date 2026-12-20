import { Pool } from "pg";
import { z } from "zod";

export type Query = <T = Record<string, unknown>>(
	sql: string,
	params?: unknown[],
) => Promise<T[]>;
export type Database = <R>(
	owner: string,
	work: (query: Query) => Promise<R>,
) => Promise<R>;
export const ownerId = () => z.uuid().parse(process.env.HEALTH_OWNER_ID);

function inCloudflareWorker() {
	return globalThis.navigator?.userAgent === "Cloudflare-Workers";
}

export function connection(raw: string | undefined, admin = false) {
	if (!raw) throw Error("missing_config");
	const url = new URL(raw);
	const local = ["localhost", "127.0.0.1"].includes(url.hostname);
	if (
		!["postgres:", "postgresql:"].includes(url.protocol) ||
		!/^\/[a-zA-Z0-9_-]+$/.test(url.pathname) ||
		!url.password ||
		!url.username ||
		(!admin && url.username !== "health_app") ||
		(!local &&
			(process.env.ENABLE_NEON_DB !== "true" ||
				!/^[a-z0-9.-]+\.neon\.tech$/.test(url.hostname)))
	)
		throw Error("invalid_config");
	// Parse fields explicitly so URL options cannot override certificate verification.
	return {
		host: url.hostname,
		port: Number(url.port || 5432),
		database: url.pathname.slice(1),
		user: decodeURIComponent(url.username),
		password: decodeURIComponent(url.password),
		ssl: local ? false : { rejectUnauthorized: true },
		// pg-cloudflare verifies TLS through Workers sockets, which do not expose
		// the peer certificate to pg for SCRAM channel binding.
		enableChannelBinding: !local && !inCloudflareWorker(),
		max: 4,
		connectionTimeoutMillis: 6000,
		idleTimeoutMillis: 10000,
	};
}
const verifiedRoles = new Set<string>();
export async function run<R>(
	pool: Pool,
	owner: string,
	work: (query: Query) => Promise<R>,
	admin = false,
	roleCacheKey?: string,
) {
	z.uuid().parse(owner);
	const client = await pool.connect();
	try {
		await client.query(
			admin ? "BEGIN ISOLATION LEVEL REPEATABLE READ" : "BEGIN",
		);
		await client.query(
			"SELECT set_config('statement_timeout','10000',true), set_config('TimeZone','UTC',true), set_config('health.owner',$1,true)",
			[owner],
		);
		const skipRoleCheck =
			admin || (roleCacheKey !== undefined && verifiedRoles.has(roleCacheKey));
		if (!skipRoleCheck) {
			const result = await client.query(
				"SELECT current_user='health_app' AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=pg_roles.oid) AS safe FROM pg_roles WHERE rolname=current_user",
			);
			if (!result.rows[0]?.safe) throw Error("invalid_role");
			if (roleCacheKey) verifiedRoles.add(roleCacheKey);
		}
		const value = await work(
			async (sql, params) => (await client.query(sql, params)).rows,
		);
		await client.query("COMMIT");
		return value;
	} catch (error) {
		await client.query("ROLLBACK").catch(() => {});
		throw error;
	} finally {
		client.release();
	}
}
let pool: Pool | undefined;
let poolKey: string | undefined;
function activeDatabaseUrl() {
	return process.env.HYPERDRIVE_URL || process.env.DATABASE_URL;
}
export const database: Database = async (owner, work) => {
	const raw = activeDatabaseUrl();
	const key = raw ? `${new URL(raw).host}${new URL(raw).pathname}` : undefined;
	if (inCloudflareWorker()) {
		const requestPool = new Pool(connection(raw));
		requestPool.on("error", () => console.error("database_unavailable"));
		try {
			return await run(requestPool, owner, work, false, key);
		} finally {
			await requestPool.end();
		}
	}
	if (!pool || poolKey !== key) {
		pool = new Pool(connection(raw));
		poolKey = key;
		pool.on("error", () => console.error("database_unavailable"));
	}
	return run(pool, owner, work, false, key);
};
