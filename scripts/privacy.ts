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
	const secretEnvVars = new Set([
		"NEON_AUTH_COOKIE_SECRET",
		"DATABASE_URL",
		"HYPERDRIVE_URL",
		"GARMIN_API_KEY",
		"HEALTH_OWNER_ID",
		"NEON_AUTH_BASE_URL",
		"CLOUDFLARE_API_TOKEN",
		"AI_GEMINI_API_KEY",
		"AI_GROQ_API_KEY",
		"AI_OPENROUTER_API_KEY",
		"AI_QWEN_API_KEY",
		"AI_OLLAMA_BASE_URL",
	]);
	const secrets = new Set<string>();
	for (const [name, value] of Object.entries(process.env)) {
		if (name.startsWith("NEXT_PUBLIC_")) throw Error();
		if (value && secretEnvVars.has(name)) secrets.add(value);
	}
	for (const name of await readdir(".")) {
		if (!/^\.env($|\.)/.test(name)) continue;
		const file = await lstat(name);
		if (!file.isFile() || (name !== ".env.example" && file.mode & 0o077))
			throw Error();
		const vars = parseEnv(await readFile(name, "utf8"));
		for (const [k, v] of Object.entries(vars)) {
			if (k.startsWith("NEXT_PUBLIC_")) throw Error();
			if (v && secretEnvVars.has(k)) {
				if (name === ".env.example") throw Error();
				secrets.add(v);
			}
		}
	}
	if (process.argv.includes("--bundle")) {
		for (const root of [".next/static", "dist"]) {
			let entries: string[] = [];
			try {
				entries = await readdir(root, { recursive: true });
			} catch {
				continue;
			}
			for (const file of entries) {
				if (!/\.(js|mjs|cjs|css|map|json|html)$/.test(file)) continue;
				const content = await readFile(`${root}/${file}`, "utf8");
				for (const secret of secrets)
					if (content.includes(secret)) throw Error();
			}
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
