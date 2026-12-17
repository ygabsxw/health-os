import { lstat, readFile } from "node:fs/promises";
import { synthetic } from "../src/validation/synthetic.ts";

async function smoke() {
	const path = process.argv[2] ?? "";
	if (!/^\.private\/apple-[a-f0-9-]+\.key$/.test(path)) throw Error();
	const info = await lstat(path);
	if (!info.isFile() || (info.mode & 0o077) !== 0 || info.size !== 64)
		throw Error();
	const token = await readFile(path, "utf8");
	if (!/^[a-f0-9]{64}$/.test(token)) throw Error();
	const batch = synthetic.parse(
		JSON.parse(
			await readFile("tests/fixtures/shortcut.synthetic.json", "utf8"),
		),
	);
	for (let i = 0; i < 2; i++) {
		const res = await fetch("http://127.0.0.1:3000/api/ingest/apple-health", {
			method: "POST",
			body: JSON.stringify(batch),
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
			},
			redirect: "error",
			signal: AbortSignal.timeout(15000),
		});
		if (!res.ok) throw Error();
		const { accepted, duplicates } = await res.json();
		if (accepted === 0 && duplicates === 1)
			console.info("Lote sintético duplicado.");
		else if (i === 0 && accepted === 1 && duplicates === 0)
			console.info("Lote sintético aceito.");
		else throw Error();
	}
}
smoke().catch(() => {
	console.error("Falha na prova local. Verifique ambiente e token.");
	process.exitCode = 1;
});
