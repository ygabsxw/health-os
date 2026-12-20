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
	"journal_revisions",
	"energy_runs",
	"energy_selections",
	"sleep_revisions",
	"ai_chat_messages",
	"body_measurement_tombstones",
] as const;
const counts = [4, 6, 7, 8, 9, 10, 11, 13, 15, 16, 18, 19, 21];
const magic = Buffer.from("HOS1");
const limit = 64 * 1024 * 1024;

async function availableTables(q: Query) {
	const present = await q<{ name: string; ready: boolean }>(
		"SELECT name,to_regclass('health.'||name) IS NOT NULL AS ready FROM unnest($1::text[]) AS items(name)",
		[tables],
	);
	const available = tables.filter((t) =>
		present.some((p) => p.name === t && p.ready),
	);
	if (
		!counts.includes(available.length) ||
		available.some((t, i) => t !== tables[i])
	)
		throw Error("incomplete_schema");
	return available;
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
					: table === "journal_revisions"
						? "id,revision"
						: table === "sleep_revisions" || table === "diary_entries"
							? "day,revision"
							: table === "ai_consents" || table === "user_settings"
								? "revision"
								: table === "body_measurement_tombstones"
									? "measurement_id"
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
	const safeCsv = (v: unknown) => {
		const raw = String(v ?? "");
		const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
		return /[",\n\r]/.test(neutralized)
			? `"${neutralized.replaceAll('"', '""')}"`
			: neutralized;
	};
	const csv = ["metric,local_day,value,unit"];
	for (const entry of entries.slice(2, 4)) {
		for (const r of JSON.parse(entry.data))
			csv.push([r.metric, r.local_day, r.value, r.unit].map(safeCsv).join(","));
	}
	const content = JSON.stringify({
		version: counts.indexOf(entries.length) + 1,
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
			version: z.int().min(1).max(counts.length),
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
	if (manifest.entries.length !== counts[manifest.version - 1])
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
