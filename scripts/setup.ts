import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const template = await readFile(".env.example", "utf8");
try {
	await writeFile(
		".env.local",
		template.replace(
			/^NEON_AUTH_COOKIE_SECRET=$/m,
			`NEON_AUTH_COOKIE_SECRET=${randomBytes(48).toString("hex")}`,
		),
		{ flag: "wx", mode: 0o600 },
	);
	console.info("Configuração local criada. Conexões externas desabilitadas.");
} catch {
	console.error("Arquivo existente ou inacessível. Nada foi substituído.");
	process.exitCode = 1;
}
