import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, vi } from "vitest";
import type { Database, Query } from "../src/db/connection.ts";
import { journalSignals } from "../src/db/journal.ts";
import { journalApi } from "../src/server/journal.ts";
import { builtins } from "../src/validation/journal.ts";

test("journal owner, partial scores, timestamps, revisions, tombstones, typed answers and missing vs no", async () => {
	const pg = new PGlite(),
		owner = randomUUID(),
		other = randomUUID(),
		origin = "http://localhost:3000";
	const day = "2025-03-20",
		now = new Date("2030-01-01T18:00:00Z");
	const db: Database = (id, work) =>
		pg.transaction(async (tx) => {
			await tx.query("SET LOCAL ROLE health_app");
			await tx.query("SELECT set_config('health.owner',$1,true)", [id]);
			const q: Query = async <T>(sql: string, args?: unknown[]) =>
				(await tx.query<T>(sql, args)).rows;
			return work(q);
		});
	function call(data?: object, id: string | null = owner, host = origin) {
		return journalApi(
			new Request(
				data ? origin : `${origin}?from=${day}&to=${day}`,
				data
					? {
							method: "POST",
							headers: { origin: host, "content-type": "application/json" },
							body: JSON.stringify(data),
						}
					: {},
			),
			db,
			async () => id,
			now,
		);
	}
	const draft = {
		day,
		time: "19:19",
		revision: 0,
		id: randomUUID(),
		body: {
			kind: "checkin",
			period: "day",
			energy: 0,
			muscles: [{ muscle: "chest", fatigue: 6 }],
		},
	};
	try {
		const names = (await readdir("migrations"))
			.filter((name) => name.endsWith(".sql") && name <= "011_journal.sql")
			.sort();
		for (const name of names)
			await pg.exec(await readFile(`migrations/${name}`, "utf8"));
		vi.stubEnv("APP_ORIGIN", origin);
		vi.stubEnv("ENABLE_NEON_DB", "false");
		vi.stubEnv("APP_TIMEZONE", "America/Sao_Paulo");
		expect((await call(undefined, null)).status).toBe(401);
		expect((await call(draft, owner, "https://example.invalid")).status).toBe(
			403,
		);
		expect((await call({ ...draft, day: "2030-01-01" })).status).toBe(400);
		expect(
			(await call({ ...draft, body: { kind: "checkin", period: "day" } }))
				.status,
		).toBe(400);
		expect((await call(draft)).status).toBe(200);
		expect((await (await call(draft)).json()).entry.revision).toBe(1);
		const signal = () =>
			db(owner, (q) => journalSignals(q, day, day, now.toISOString()));
		expect(await signal()).toMatchObject([
			{ at: `${day}T22:19:00.000Z`, energy: 0, muscles: draft.body.muscles },
		]);
		expect((await call({ ...draft, time: "19:20" })).status).toBe(409);
		expect((await call({ ...draft, time: "19:20", revision: 1 })).status).toBe(
			200,
		);
		expect((await call({ ...draft, deleted: true, revision: 2 })).status).toBe(
			200,
		);
		expect(await signal()).toEqual([]);
		const event = {
			...draft,
			id: randomUUID(),
			body: { kind: "event", habit: builtins[0]?.id, value: false },
		};
		expect(
			(await call({ ...event, body: { ...event.body, value: 2 } })).status,
		).toBe(400);
		expect((await call(event)).status).toBe(200);
		expect((await (await call()).json()).entries).toMatchObject([
			{ body: event.body },
		]);
		expect((await (await call(undefined, other)).json()).entries).toEqual([]);
		const definition = {
			...draft,
			id: randomUUID(),
			body: {
				kind: "definition",
				name: "Teste",
				type: "number",
				group: "Personalizado",
				unit: "m",
				favorite: true,
				paused: false,
			},
		};
		expect((await call(definition)).status).toBe(200);
		expect(
			(
				await call({
					...draft,
					id: randomUUID(),
					body: { kind: "event", habit: definition.id, value: 0 },
				})
			).status,
		).toBe(200);
	} finally {
		vi.unstubAllEnvs();
		await pg.close();
	}
}, 20000);

import { impact } from "../src/engines/journal.ts";
import type { Change } from "../src/validation/journal.ts";

test("journal impact excludes unreported days and matches next-day outcomes including explicit zero", () => {
	const h = builtins[0];
	if (!h) throw Error();
	const entries: Change[] = [];
	for (let d = 1; d <= 4; d++) {
		const day = `2025-04-0${d}`;
		const base = { day, time: "10:00", revision: 1, id: randomUUID() };
		if (d < 3)
			entries.push({
				...base,
				body: { kind: "event", habit: h.id, value: d === 1 },
			});
		entries.push({
			...base,
			id: randomUUID(),
			body: { kind: "checkin", period: "day", energy: d === 3 ? 0 : 8 },
		});
	}
	const result = impact(
		{ entries, canSave: false, links: [], outcomes: {} },
		h,
		{
			from: "2025-04-01",
			to: "2025-04-04",
			weekday: "",
			modality: "",
			lag: 1,
			target: "energy",
			threshold: "1",
		},
	);
	expect(result).toMatchObject({
		a: { n: 1, mean: 8 },
		b: { n: 1, mean: 0 },
		delta: 8,
		limited: true,
	});
});
