import {
	createHash,
	randomBytes,
	randomUUID,
	timingSafeEqual,
} from "node:crypto";
import { once } from "node:events";
import { lstat, readFile } from "node:fs/promises";
import { createServer } from "node:http";

import { z } from "zod";

import { synthetic } from "../../src/validation/synthetic.ts";

export { synthetic };

const hash = (value: string) => createHash("sha256").update(value).digest();
export function receiver(tokenHash: Buffer, expires: number) {
	let seen = false,
		requests = 0;
	return createServer(
		{ requestTimeout: 5000, headersTimeout: 5000 },
		async (req, res) => {
			function finish(code: number, body: object = {}) {
				res.writeHead(code, {
					"Cache-Control": "no-store",
					"Content-Type": "application/json",
					Connection: "close",
				});
				res.end(JSON.stringify(body));
			}
			if (++requests > 60) return finish(429);
			if (req.method !== "POST" || req.url !== "/api/ingest/apple-health")
				return finish(404);
			if (
				Date.now() >= expires ||
				!timingSafeEqual(hash(req.headers.authorization ?? ""), tokenHash)
			)
				return finish(401);
			if (req.headers["content-type"]?.split(";")[0] !== "application/json")
				return finish(415);
			try {
				const chunks = [];
				let size = 0;
				for await (const chunk of req) {
					size += chunk.length;
					if (size > 4096) return finish(413);
					chunks.push(chunk);
				}
				synthetic.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
				const duplicate = seen;
				seen = true;
				finish(200, {
					accepted: duplicate ? 0 : 1,
					duplicates: duplicate ? 1 : 0,
					rejected: 0,
					requestId: randomUUID(),
				});
			} catch {
				finish(400, { rejected: 1 });
			}
		},
	);
}

// Exercise the Shortcut body over HTTP on this machine. Never persist a secret.
export async function roundTrip(path: string) {
	const body = await loadSynthetic(path);
	const port = z.coerce
		.number()
		.int()
		.min(0)
		.max(65535)
		.parse(process.env.POC_PORT ?? 0);
	const auth = `Bearer ${randomBytes(32).toString("hex")}`;
	const server = receiver(hash(auth), Date.now() + 30000);
	try {
		server.listen(port, "127.0.0.1");
		await once(server, "listening");
		const addr = server.address();
		if (!addr || typeof addr === "string") throw Error();
		const send = async () => {
			const result = await fetch(
				`http://127.0.0.1:${addr.port}/api/ingest/apple-health`,
				{
					method: "POST",
					redirect: "error",
					signal: AbortSignal.timeout(5000),
					headers: { Authorization: auth, "Content-Type": "application/json" },
					body,
				},
			);
			if (!result.ok) throw Error();
			return z
				.strictObject({
					accepted: z.number(),
					duplicates: z.number(),
					rejected: z.number(),
					requestId: z.uuid(),
				})
				.parse(await result.json());
		};
		const first = await send(),
			replay = await send();
		if (
			first.accepted !== 1 ||
			first.duplicates !== 0 ||
			replay.accepted !== 0 ||
			replay.duplicates !== 1
		)
			throw Error();
		return { synthetic: true, first, replay };
	} finally {
		server.close();
		server.closeAllConnections();
	}
}
async function loadSynthetic(path: string) {
	const info = await lstat(path);
	if (!info.isFile() || info.size > 4096) throw Error();
	const file = await readFile(path);
	if (file.length > 4096) throw Error();
	return JSON.stringify(synthetic.parse(JSON.parse(file.toString("utf8"))));
}
export async function validate(path: string) {
	await loadSynthetic(path);
	return { synthetic: true, valid: true };
}
