import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { backup, decrypt, restore } from "../scripts/backup.ts";
import type { Database, Query } from "../src/db/connection.ts";
import { choose, compute, history, selection } from "../src/db/lab.ts";
import { defaults, initial, version } from "../src/engines/contracts.ts";
import { labApi } from "../src/server/lab.ts";

const pg = new PGlite();
const owner = randomUUID(),
	other = randomUUID();
const day = "2026-02-01",
	next = "2026-02-02",
	now = "2026-02-03T00:00:00Z";
const sql = await readFile("migrations/001_foundation.sql", "utf8");
const lab = await readFile("migrations/002_lab.sql", "utf8");
function adapter(base: PGlite): Database {
	return (id, work) =>
		base.transaction(async (tx) => {
			await tx.query("SET LOCAL ROLE health_app");
			await tx.query("SELECT set_config('health.owner',$1,true)", [id]);
			const q: Query = async <T>(sql: string, params?: unknown[]) =>
				(await tx.query<T>(sql, params)).rows;
			return work(q);
		});
}
const db = adapter(pg);
const job = randomUUID();
async function add(q: Query, revision: number, at: string, seconds: number) {
	const id = randomUUID();
	await q(
		`INSERT INTO health.raw_records(owner_id,id,job_id,source,kind,external_id,revision,digest,payload,created_at)
 VALUES($1,$2,$3,'garmin','sleep','synthetic',$4,$5,'{}',$6)`,
		[owner, id, job, revision, String(revision).repeat(64), at],
	);
	await q(
		`INSERT INTO health.daily_metrics(owner_id,raw_id,local_day,metric,value,unit,created_at)
 VALUES($1,$2,$3,'sleepTimeSeconds',$4,'s',$5)`,
		[owner, id, day, seconds, at],
	);
}
beforeAll(async () => {
	await pg.exec(sql);
	await db(owner, async (q) => {
		expect((await selection(q)).ready).toBe(false);
		await q(
			"INSERT INTO health.sync_jobs(owner_id,id,provider,batch_id,digest,state,accepted,duplicates) VALUES ($1,$2,'garmin','synthetic',$3,'done',2,0)",
			[owner, job, "a".repeat(64)],
		);
		await add(q, 1, `${day}T10:00:00Z`, 24000);
		await add(q, 2, `${next}T03:00:00Z`, 27000);
	});
	await pg.exec(lab);
}, 30000);
afterEach(() => {
	vi.unstubAllEnvs();
});
afterAll(async () => {
	await pg.close();
});
const run = (q: Query, dry: boolean, base = 465) =>
	compute(
		q,
		owner,
		day,
		next,
		now,
		"America/Sao_Paulo",
		{ ...defaults, base },
		dry,
	);
test("dry run, revisions at midnight, immutable results and idempotency", async () => {
	await db(owner, async (q) => {
		const preview = await run(q, true);
		expect(preview.results[0]?.sleep.minutes).toBe(400);
		expect(preview.results[1]?.sleep.minutes).toBeNull();
		expect(await history(q, day, next, undefined)).toEqual([]);
		expect((await run(q, false)).inserted).toBe(2);
		expect((await run(q, false)).inserted).toBe(0);
		expect((await run(q, false, 500)).inserted).toBe(2);
		const rows = await history(q, day, next, "sleep", version);
		expect(rows.length).toBe(4);
		expect(rows[0]).not.toHaveProperty("inputs");
		const [stored] = await q(
			"SELECT inputs->0->'input'->>'sleep' AS minutes FROM health.algorithm_runs WHERE local_day=$1",
			[next],
		);
		expect(stored?.minutes).toBe("450");
	});
	await expect(
		db(owner, (q) => q("UPDATE health.algorithm_runs SET results='{}'")),
	).rejects.toThrow();
});
test("selection is explicit, persistent and isolated from calculations and other users", async () => {
	const chosen = { ...initial, recovery: "C" } as const;
	await db(owner, (q) => choose(q, owner, chosen));
	expect((await db(owner, selection)).models).toEqual(chosen);
	await db(owner, (q) => run(q, true));
	expect((await db(owner, selection)).models).toEqual(chosen);
	expect((await db(other, selection)).models).toEqual(initial);
	expect(await db(other, (q) => history(q, day, next, undefined))).toEqual([]);
	await expect(db(other, (q) => choose(q, owner, chosen))).rejects.toThrow();
});
test("lab endpoints enforce schema, session, origin and remote storage policy", async () => {
	const origin = "http://localhost:3000";
	vi.stubEnv("APP_ORIGIN", origin);
	vi.stubEnv("ENABLE_NEON_DB", "true");
	vi.stubEnv("ALLOW_REMOTE_HEALTH", "false");
	const body = { from: day, to: next, version, dryRun: true };
	function send(value: object, host = origin, id: string | null = owner) {
		return labApi(
			new Request(origin, {
				method: "POST",
				headers: { origin: host, "content-type": "application/json" },
				body: JSON.stringify(value),
			}),
			"recompute",
			db,
			async () => id,
		);
	}
	expect((await send(body, origin, null)).status).toBe(401);
	expect((await send(body, "https://example.org")).status).toBe(403);
	expect((await send({ ...body, dryRun: false })).status).toBe(403);
	expect((await send({ ...body, owner })).status).toBe(400);
	expect((await send({ ...body, to: "2026-04-01" })).status).toBe(400);
	expect((await send(body)).status).toBe(200);
});
test("backup restores versions and selections, including pre-lab format", async () => {
	const key = randomBytes(32);
	const bytes = await db(owner, (q) => backup(q, owner, key));
	expect(decrypt(bytes, key, owner).version).toBe(2);
	const dest = new PGlite();
	try {
		await dest.exec(sql);
		const old = await adapter(dest)(owner, (q) => backup(q, owner, key));
		await dest.exec(lab);
		const admin: Database = (id, work) =>
			dest.transaction(async (tx) => {
				await tx.query("SELECT set_config('health.owner',$1,true)", [id]);
				const q: Query = async <T>(s: string, p?: unknown[]) =>
					(await tx.query<T>(s, p)).rows;
				return work(q);
			});
		await admin(owner, (q) => restore(q, owner, key, old));
		await admin(owner, (q) => restore(q, owner, key, bytes));
		const copy = await admin(owner, (q) => backup(q, owner, key));
		expect(decrypt(copy, key, owner)).toEqual(decrypt(bytes, key, owner));
	} finally {
		await dest.close();
	}
}, 30000);
