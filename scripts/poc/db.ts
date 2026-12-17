import { strict as assert } from "node:assert";
import { PGlite } from "@electric-sql/pglite";

export function projection(bytesPerRow: number, intervalSeconds: number) {
	const annualMB = (bytesPerRow * 365 * 86400) / intervalSeconds / 1e6;
	const quota = (mb: number) => ({
		days70: Math.floor((mb * 0.7 * 365) / annualMB),
		days90: Math.floor((mb * 0.9 * 365) / annualMB),
	});
	return {
		intervalSeconds,
		annualMB: Math.round(annualMB),
		neon: quota(1000),
		supabase: quota(500),
	};
}

// Synthetic, disposable database only. No external connection string.
export async function benchmark() {
	const db = new PGlite();
	const samples = 86400;
	let backup: Blob;
	let stats: { total: number; indexes: number } | undefined;
	const check =
		"SELECT count(*)::int AS n, md5(string_agg(row_to_json(s)::text, '' ORDER BY ts)) AS digest FROM samples s";
	let baseline: unknown[];
	try {
		await db.exec(`
      CREATE ROLE poc_reader;
      CREATE TABLE samples(
        owner_id uuid NOT NULL, source smallint NOT NULL, ts timestamptz NOT NULL,
        bpm smallint NOT NULL CHECK (bpm>0), quality smallint NOT NULL,
        PRIMARY KEY(owner_id,source,ts));
      ALTER TABLE samples ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON samples TO poc_reader;
      CREATE POLICY isolate ON samples FOR SELECT TO poc_reader
        USING (owner_id = current_setting('poc.owner',true)::uuid);
      INSERT INTO samples SELECT '00000000-0000-4000-8000-000000000001',1,
        '2000-01-01 00:00:00+00'::timestamptz + i*interval '1 second',60+i%40,1
        FROM generate_series(0,86399) i;
      SET ROLE poc_reader;
    `);
		const count = async () =>
			(await db.query<{ n: number }>("SELECT count(*)::int AS n FROM samples"))
				.rows[0]?.n;
		assert.equal(await count(), 0);
		await db.exec("SET poc.owner='00000000-0000-4000-8000-000000000002'");
		assert.equal(await count(), 0);
		await db.exec("SET poc.owner='00000000-0000-4000-8000-000000000001'");
		assert.equal(await count(), samples);
		await db.exec("RESET ROLE");
		stats = (
			await db.query<{ total: number; indexes: number }>(`
      SELECT pg_total_relation_size('samples')::int AS total,pg_indexes_size('samples')::int AS indexes`)
		).rows[0];
		assert.ok(stats);
		baseline = (await db.query(check)).rows;
		backup = await db.dumpDataDir("gzip");
	} finally {
		await db.close();
	}
	const restored = new PGlite({ loadDataDir: backup });
	try {
		assert.deepEqual((await restored.query(check)).rows, baseline);
	} finally {
		await restored.close();
	}
	const bytesPerRow = stats.total / samples;
	return {
		synthetic: true,
		samples,
		...stats,
		bytesPerRow,
		rls: true,
		restore: true,
		forecast: [60, 5, 1].map((seconds) => projection(bytesPerRow, seconds)),
	};
}
