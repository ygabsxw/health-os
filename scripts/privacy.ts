import { execFileSync } from "node:child_process";
import { lstat, readdir, readFile } from "node:fs/promises";
import { parseEnv } from "node:util";

async function check() {
	const tracked = execFileSync("git", ["ls-files", "-z"], {
		encoding: "utf8",
	}).split("\0");
	if (
		tracked.some(
			(p) =>
				p !== ".env.example" &&
				/(^|\/)\.private\/|(^|\/)\.env|\.(key|enc|pem|dump|fit|gpx|zip|xml|csv)$/i.test(
					p,
				),
		)
	)
		throw Error();
	for (const path of [
		".env.local",
		".env.production",
		".private/example",
		".env.test.local",
	]) {
		execFileSync("git", ["check-ignore", "-q", path]);
	}
	const secrets = new Set<string>();
	for (const [name, value] of Object.entries(process.env)) {
		if (name.startsWith("NEXT_PUBLIC_")) throw Error();
		if (
			value &&
			[
				"NEON_AUTH_COOKIE_SECRET",
				"DATABASE_URL",
				"GARMIN_API_KEY",
				"HEALTH_OWNER_ID",
				"NEON_AUTH_BASE_URL",
			].includes(name)
		)
			secrets.add(value);
	}
	for (const name of await readdir(".")) {
		if (!/^\.env($|\.)/.test(name)) continue;
		const file = await lstat(name);
		if (!file.isFile() || (name !== ".env.example" && file.mode & 0o077))
			throw Error();
		const vars = parseEnv(await readFile(name, "utf8"));
		for (const [k, v] of Object.entries(vars)) {
			if (k.startsWith("NEXT_PUBLIC_")) throw Error();
			if (
				v &&
				[
					"NEON_AUTH_COOKIE_SECRET",
					"DATABASE_URL",
					"GARMIN_API_KEY",
					"HEALTH_OWNER_ID",
					"NEON_AUTH_BASE_URL",
				].includes(k)
			) {
				if (name === ".env.example") throw Error();
				secrets.add(v);
			}
		}
	}
	if (process.argv.includes("--bundle")) {
		for (const file of await readdir(".next/static", { recursive: true })) {
			if (!/\.(js|css|map)$/.test(file)) continue;
			const content = await readFile(`.next/static/${file}`, "utf8");
			for (const secret of secrets) if (content.includes(secret)) throw Error();
		}
	}
}
check()
	.then(() => console.info("Proteções locais verificadas."))
	.catch(() => {
		console.error(
			"Verifique Git, permissões de .env, variáveis públicas e artefatos do cliente. Detalhes omitidos.",
		);
		process.exitCode = 1;
	});
