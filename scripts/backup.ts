import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Query } from "../src/db/connection.ts";
import { sha } from "../src/server/security.ts";

// Omit credentials, including token hashes. Fixed identifiers only.
const tables = [
	"sync_jobs",
	"raw_records",
	"samples",
	"daily_metrics",
	"algorithm_runs",
	"model_selections",
	"checkins",
	"workouts",
	"training_history",
	"nutrition_history",
	"diary_entries",
	"ai_consents",
	"ai_events",
	"user_settings",
	"body_measurements",
] as const;
const magic = Buffer.from("HOS1");
const limit = 64 * 1024 * 1024;

async function availableTables(q: Query) {
	const [schema] = await q(
		"SELECT to_regclass('health.algorithm_runs') IS NOT NULL AS lab, to_regclass('health.checkins') IS NOT NULL AS journal, to_regclass('health.workouts') IS NOT NULL AS workouts, to_regclass('health.training_history') IS NOT NULL AS training, to_regclass('health.nutrition_history') IS NOT NULL AS nutrition, to_regclass('health.diary_entries') IS NOT NULL AS diary, to_regclass('health.ai_consents') IS NOT NULL AND to_regclass('health.ai_events') IS NOT NULL AS ai, to_regclass('health.user_settings') IS NOT NULL AND to_regclass('health.body_measurements') IS NOT NULL AS settings",
	);
	return tables.slice(
		0,
		schema?.settings
			? 15
			: schema?.ai
				? 13
				: schema?.diary
					? 11
					: schema?.nutrition
						? 10
						: schema?.training
							? 9
							: schema?.workouts
								? 8
								: schema?.journal
									? 7
									: schema?.lab
										? 6
										: 4,
	);
}
async function snapshot(q: Query, owner: string) {
	const entries = [];
	let size = 0;
	for (const table of await availableTables(q)) {
		const order =
			table === "samples" || table === "daily_metrics"
				? "raw_id,metric"
				: table === "nutrition_history"
					? "kind,id,revision"
					: table === "diary_entries"
						? "day,revision"
						: table === "ai_consents" || table === "user_settings"
							? "revision"
							: "id";
		const [result] = await q<{ data: string }>(
			`SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY ${order}),'[]')::text AS data FROM health.${table} t WHERE owner_id=$1`,
			[owner],
		);
		if (!result) throw Error("missing");
		size += Buffer.byteLength(result.data);
		if (size > limit) throw Error("size");
		entries.push({ table, data: result.data, sha256: sha(result.data) });
	}
	return entries;
}
export async function backup(q: Query, owner: string, key: Buffer) {
	const entries = await snapshot(q, owner);
	const csv = ["metric,local_day,value,unit"];
	for (const entry of entries.slice(2, 4)) {
		for (const r of JSON.parse(entry.data))
			csv.push([r.metric, r.local_day, r.value, r.unit].join(","));
	}
	const content = JSON.stringify({
		version:
			entries.length === 4
				? 1
				: entries.length === 6
					? 2
					: entries.length === 7
						? 3
						: entries.length === 8
							? 4
							: entries.length === 9
								? 5
								: entries.length === 10
									? 6
									: entries.length === 11
										? 7
										: entries.length === 13
											? 8
											: 9,
		owner,
		entries,
		csv: csv.join("\n"),
	});
	if (Buffer.byteLength(content) > limit) throw Error("size");
	const nonce = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", key, nonce);
	cipher.setAAD(magic);
	const encrypted = Buffer.concat([cipher.update(content), cipher.final()]);
	return Buffer.concat([magic, nonce, cipher.getAuthTag(), encrypted]);
}
export function decrypt(bytes: Buffer, key: Buffer, owner: string) {
	if (bytes.length > limit + 32 || !bytes.subarray(0, 4).equals(magic))
		throw Error("format");
	const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(4, 16));
	decipher.setAAD(magic);
	decipher.setAuthTag(bytes.subarray(16, 32));
	const plain = Buffer.concat([
		decipher.update(bytes.subarray(32)),
		decipher.final(),
	]);
	const manifest = z
		.strictObject({
			version: z.union([
				z.literal(1),
				z.literal(2),
				z.literal(3),
				z.literal(4),
				z.literal(5),
				z.literal(6),
				z.literal(7),
				z.literal(8),
				z.literal(9),
			]),
			owner: z.literal(owner),
			entries: z
				.array(
					z.strictObject({
						table: z.enum(tables),
						data: z.string(),
						sha256: z.string(),
					}),
				)
				.max(tables.length),
			csv: z.string(),
		})
		.parse(JSON.parse(plain.toString()));
	if (
		manifest.entries.length !==
		(manifest.version === 1
			? 4
			: manifest.version === 2
				? 6
				: manifest.version === 3
					? 7
					: manifest.version === 4
						? 8
						: manifest.version === 5
							? 9
							: manifest.version === 6
								? 10
								: manifest.version === 7
									? 11
									: manifest.version === 8
										? 13
										: tables.length)
	)
		throw Error("manifest");
	for (const [i, e] of manifest.entries.entries()) {
		if (
			tables[i] !== e.table ||
			sha(e.data) !== e.sha256 ||
			!JSON.parse(e.data).every(
				(row: { owner_id: string }) => row.owner_id === owner,
			)
		)
			throw Error("manifest");
	}
	return manifest;
}
export async function restore(
	q: Query,
	owner: string,
	key: Buffer,
	bytes: Buffer,
) {
	const { entries } = decrypt(bytes, key, owner);
	const available = await availableTables(q);
	if (entries.length > available.length) throw Error("schema");
	await q(
		`LOCK TABLE ${available.map((t) => `health.${t}`).join(",")}, health.tokens IN ACCESS EXCLUSIVE MODE`,
	);
	if ((await q("SELECT 1 FROM health.tokens LIMIT 1")).length)
		throw Error("not_empty");
	for (const table of available) {
		if ((await q(`SELECT 1 FROM health.${table} LIMIT 1`)).length)
			throw Error("not_empty");
	}
	for (const { table, data } of entries) {
		await q(
			`INSERT INTO health.${table} SELECT * FROM jsonb_populate_recordset(NULL::health.${table}, $1::jsonb)`,
			[data],
		);
	}
	const copy = await snapshot(q, owner);
	if (
		copy
			.slice(0, entries.length)
			.some((entry, i) => entry.sha256 !== entries[i]?.sha256)
	)
		throw Error("checksum");
}
