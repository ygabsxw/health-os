import { randomBytes, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { Pool } from "pg";
import { connection, ownerId, run } from "../src/db/connection.ts";
import { rotate, scopeSchema } from "../src/server/security.ts";
import { backup, decrypt, restore } from "./backup.ts";

const exclusive = { mode: 0o600, flag: "wx" };
async function privateFile(path: string, limit: number) {
	const info = await lstat(path);
	if (!info.isFile() || (info.mode & 0o077) !== 0 || info.size > limit)
		throw Error();
	return readFile(path);
}
async function main() {
	process.umask(0o077);
	const [command, arg, keyPath] = process.argv.slice(2);
	if (command === "keygen" && arg) {
		await writeFile(arg, randomBytes(32), exclusive);
		return;
	}
	if (
		!command ||
		![
			"migrate",
			"configure-app",
			"rotate",
			"revoke",
			"backup",
			"restore-empty",
			"export",
		].includes(command)
	)
		throw Error();
	process.loadEnvFile(".env.local");
	const owner = ownerId();
	if (command === "export" && arg && keyPath) {
		const data = decrypt(
			await privateFile(arg, 67108896),
			await privateFile(keyPath, 32),
			owner,
		);
		const dir = `.private/export-${randomUUID()}`;
		await mkdir(dir, { recursive: true, mode: 0o700 });
		await writeFile(`${dir}/manifest.json`, JSON.stringify(data), exclusive);
		await writeFile(`${dir}/metrics.csv`, data.csv, exclusive);
		return;
	}
	// Admin URL never goes in the Next.js environment or command line.
	if (process.stdin.isTTY) throw Error();
	let raw = "";
	for await (const chunk of process.stdin) {
		raw += chunk;
		if (raw.length > 4096) throw Error();
	}
	const target = connection(raw.trim(), true);
	if (
		command === "restore-empty" &&
		target.ssl &&
		process.env.ALLOW_REMOTE_HEALTH !== "true"
	)
		throw Error();
	const pool = new Pool(target);
	pool.on("error", () => {
		process.exitCode = 1;
	});
	try {
		if (command === "migrate") {
			const {
				rows: [schema],
			} = await pool.query(
				"SELECT to_regclass('health.sync_jobs') AS foundation, to_regclass('health.algorithm_runs') AS lab, to_regclass('health.checkins') AS journal, to_regclass('health.workouts') AS workouts, to_regclass('health.training_history') AS training, to_regclass('health.nutrition_history') AS nutrition",
			);
			if (!schema.foundation)
				await pool.query(
					await readFile("migrations/001_foundation.sql", "utf8"),
				);
			if (!schema.lab)
				await pool.query(await readFile("migrations/002_lab.sql", "utf8"));
			if (!schema.journal)
				await pool.query(await readFile("migrations/003_checkins.sql", "utf8"));
			if (!schema.workouts)
				await pool.query(await readFile("migrations/004_workouts.sql", "utf8"));
			if (!schema.training)
				await pool.query(
					await readFile("migrations/005_training_history.sql", "utf8"),
				);
			if (!schema.nutrition)
				await pool.query(
					await readFile("migrations/006_nutrition.sql", "utf8"),
				);
			const {
				rows: [nutritionTools],
			} = await pool.query(
				"SELECT to_regclass('health.nutrition_habit_days') IS NOT NULL AS ready",
			);
			if (!nutritionTools.ready)
				await pool.query(
					await readFile("migrations/007_nutrition_tools.sql", "utf8"),
				);

			const {
				rows: [diary],
			} = await pool.query(
				"SELECT to_regclass('health.diary_entries') IS NOT NULL AS ready",
			);
			if (!diary.ready)
				await pool.query(await readFile("migrations/008_diary.sql", "utf8"));

			const {
				rows: [ai],
			} = await pool.query(
				"SELECT to_regclass('health.ai_consents') IS NOT NULL AND to_regclass('health.ai_events') IS NOT NULL AS ready",
			);
			if (!ai.ready)
				await pool.query(await readFile("migrations/009_ai.sql", "utf8"));

			const {
				rows: [settings],
			} = await pool.query(
				"SELECT to_regclass('health.user_settings') IS NOT NULL AND to_regclass('health.body_measurements') IS NOT NULL AS ready",
			);
			if (!settings.ready)
				await pool.query(await readFile("migrations/010_settings.sql", "utf8"));
			for (const [marker, file] of [
				["journal_revisions", "011_journal"],
				["training_plans", "012_training"],
				["energy_runs", "013_energy"],
				["sleep_revisions", "014_sleep"],
				["nutrition_activity_days", "015_nutrition"],
			] as const) {
				const { rows } = await pool.query(
					"SELECT to_regclass($1) IS NOT NULL AS ready",
					[`health.${marker}`],
				);
				if (!rows[0].ready)
					await pool.query(await readFile(`migrations/${file}.sql`, "utf8"));
			}

			return;
		}
		if (command === "configure-app") {
			const password = randomBytes(32).toString("hex");
			const config = await readFile(".env.local", "utf8");
			if (!/^DATABASE_URL=.*$/m.test(config)) throw Error();
			const appUrl = new URL(raw.trim());
			appUrl.username = "health_app";
			appUrl.password = password;
			await pool.query(`ALTER ROLE health_app PASSWORD '${password}'`);
			await writeFile(
				".env.local",
				config.replace(
					/^DATABASE_URL=.*$/m,
					() => `DATABASE_URL=${appUrl.toString()}`,
				),
				{ mode: 0o600 },
			);
			return;
		}
		await run(
			pool,
			owner,
			async (q) => {
				if (command === "rotate" || command === "revoke") {
					const scope = scopeSchema.parse(arg);
					await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
						owner + scope,
					]);
					if (command === "revoke") {
						await q(
							"UPDATE health.tokens SET revoked_at=now() WHERE owner_id=$1 AND scope=$2 AND revoked_at IS NULL",
							[owner, scope],
						);
						return;
					}
					const token = await rotate(q, owner, scope);
					await mkdir(".private", { mode: 0o700, recursive: true });
					await writeFile(
						`.private/${scope}-${randomUUID()}.key`,
						token,
						exclusive,
					);
					return;
				}
				if (!arg || !keyPath) throw Error();
				const key = await privateFile(keyPath, 32);
				if (command === "backup")
					await writeFile(arg, await backup(q, owner, key), exclusive);
				else if (command === "restore-empty")
					await restore(q, owner, key, await privateFile(arg, 67108896));
				else throw Error();
			},
			true,
		);
	} finally {
		await pool.end();
	}
}
main()
	.then(() => console.info("Operação concluída."))
	.catch(() => {
		console.error(
			"Operação interrompida. Confira destino, configuração, permissões e formato em docs/PHASE1.md.",
		);
		process.exitCode = 1;
	});
