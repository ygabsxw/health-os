import { z } from "zod";
import { loadAiState } from "../db/ai.ts";
import type { Database } from "../db/connection.ts";
import { status } from "../db/records.ts";
import {
	deleteBodyMeasurement,
	loadSettings,
	saveBodyMeasurement,
	saveUserSettings,
} from "../db/settings.ts";
import { localDay } from "../engines/contracts.ts";
import { readBody } from "../validation/batches.ts";
import { settingsCommand } from "../validation/settings.ts";
import { isGarminConfigured } from "./garmin.ts";
import { maySave, zone } from "./lab.ts";
import { HttpError, limiter, trustedRequest } from "./security.ts";

const reads = limiter(30);
const writes = limiter(12);
const exportLimit = limiter(12);
const exportQuery = z.strictObject({
	format: z.enum(["json", "csv"]).default("json"),
});

function json(body: object, code = 200) {
	return Response.json(body, {
		status: code,
		headers: { "Cache-Control": "private, no-store" },
	});
}

function handleError(error: unknown) {
	return json(
		{ error: "unavailable" },
		error instanceof HttpError
			? error.status
			: error instanceof z.ZodError
				? 400
				: 503,
	);
}

export async function settingsHandler(
	request: Request,
	db: Database,
	session: () => Promise<string | null>,
	now = new Date(),
) {
	try {
		const owner = await session();
		if (!owner) throw new HttpError(401);
		const url = new URL(request.url);
		const timezone = zone();
		const today = localDay(now, timezone);

		if (request.method === "GET") {
			reads();
			if (url.search) throw new HttpError(400);
			const payload = await db(owner, async (q) => {
				const [data, sources, ai] = await Promise.all([
					loadSettings(q),
					status(q),
					loadAiState(q, today, timezone),
				]);
				return {
					ready: data.ready,
					canSave: data.ready && maySave(),
					settings: data.settings,
					measurements: data.measurements,
					tokens: data.tokens,
					sources,
					aiConsent: ai.consent,
					garminEnabled: isGarminConfigured(),
				};
			});
			return json(payload);
		}

		if (request.method === "POST") {
			writes();
			if (!trustedRequest(request) || !maySave() || url.search) {
				throw new HttpError(403);
			}
			const command = settingsCommand.parse(await readBody(request, 8192));
			if (command.kind === "measurement" && command.measuredAt > today) {
				throw new HttpError(400);
			}
			const saved = await db(owner, async (q) => {
				if (command.kind === "settings") {
					return {
						kind: "settings" as const,
						settings: await saveUserSettings(
							q,
							owner,
							command.previous,
							command.value,
						),
					};
				}
				if (command.kind === "delete_measurement") {
					return {
						kind: "delete_measurement" as const,
						...(await deleteBodyMeasurement(q, owner, command.id)),
					};
				}
				return {
					kind: "measurement" as const,
					measurement: await saveBodyMeasurement(q, owner, command),
				};
			});
			return json(saved);
		}

		throw new HttpError(405);
	} catch (error) {
		return handleError(error);
	}
}

export async function exportHandler(
	request: Request,
	db: Database,
	session: () => Promise<string | null>,
	now = new Date(),
) {
	try {
		const owner = await session();
		if (!owner) throw new HttpError(401);
		if (request.method !== "GET") throw new HttpError(405);
		if (request.headers.get("sec-fetch-site") === "cross-site")
			throw new HttpError(403);
		exportLimit();
		const url = new URL(request.url);
		const { format } = exportQuery.parse(Object.fromEntries(url.searchParams));

		const bundle = await db(owner, async (q) => {
			const [reg] = await q<{
				checkins: boolean;
				workouts: boolean;
				nutrition: boolean;
				diary: boolean;
				ai: boolean;
				settings: boolean;
				journal: boolean;
				energy: boolean;
				training: boolean;
				sleep: boolean;
				lab: boolean;
			}>(
				`SELECT
  to_regclass('health.checkins') IS NOT NULL AS checkins,
  to_regclass('health.workouts') IS NOT NULL AS workouts,
  to_regclass('health.nutrition_history') IS NOT NULL AS nutrition,
  to_regclass('health.diary_entries') IS NOT NULL AS diary,
  to_regclass('health.ai_consents') IS NOT NULL AS ai,
  to_regclass('health.journal_revisions') IS NOT NULL AS journal,
 to_regclass('health.sleep_revisions') IS NOT NULL AS sleep,
 to_regclass('health.energy_runs') IS NOT NULL AS energy,
 to_regclass('health.training_history') IS NOT NULL AS training,
 to_regclass('health.model_selections') IS NOT NULL AS lab,
 to_regclass('health.user_settings') IS NOT NULL AS settings`,
			);
			const samples = await q<{
				metric: string;
				local_day: string;
				observed_at: string;
				ended_at: string;
				value: number;
				unit: string;
				quality: string;
			}>(
				`SELECT metric, local_day::text AS local_day, observed_at::text AS observed_at, ended_at::text AS ended_at, value, unit, quality
 FROM health.samples ORDER BY observed_at DESC LIMIT 5000`,
			);
			const dailyMetrics = await q<{
				metric: string;
				local_day: string;
				value: number;
				unit: string;
				quality: string;
			}>(
				`SELECT metric, local_day::text AS local_day, value, unit, quality
 FROM health.daily_metrics ORDER BY local_day DESC LIMIT 2000`,
			);
			const checkins = reg?.checkins
				? await q(
						`SELECT local_day::text AS day, revision, energy, fatigue, stress, soreness, created_at::text AS created_at
 FROM health.checkins ORDER BY local_day DESC, revision DESC LIMIT 1000`,
					)
				: [];
			const workouts = reg?.workouts
				? await q(
						`SELECT id, started_at::text AS started_at, details
 FROM health.workouts ORDER BY started_at DESC LIMIT 500`,
					)
				: [];
			const diary = reg?.diary
				? await q(
						`SELECT day::text AS day, revision, body, created_at::text AS created_at
 FROM health.diary_entries ORDER BY day DESC, revision DESC LIMIT 1000`,
					)
				: [];
			const nutrition = reg?.nutrition
				? await q(
						`SELECT kind, id, revision, day::text AS day, body, created_at::text AS created_at
 FROM health.nutrition_history ORDER BY created_at DESC LIMIT 2000`,
					)
				: [];
			const ai = reg?.ai
				? await q(
						`SELECT revision, body, created_at::text AS created_at
 FROM health.ai_consents ORDER BY revision DESC LIMIT 50`,
					)
				: [];
			const settingsState = reg?.settings
				? await loadSettings(q)
				: {
						ready: false,
						settings: null,
						measurements: [],
						tokens: [],
					};
			return {
				exportedAt: now.toISOString(),
				journal: reg?.journal
					? await q(
							"SELECT * FROM (SELECT DISTINCT ON(id) id,day::text AS day,revision,occurred_at,zone,body,deleted FROM health.journal_revisions ORDER BY id,revision DESC) j WHERE NOT deleted ORDER BY occurred_at DESC LIMIT 2000",
						)
					: [],
				sleep: reg?.sleep
					? await q(
							"SELECT DISTINCT ON(day) day::text AS day,revision,body FROM health.sleep_revisions ORDER BY day DESC,revision DESC LIMIT 500",
						)
					: [],
				energy: reg?.energy
					? await q(
							"SELECT DISTINCT ON(local_day) local_day::text AS local_day,as_of,version,config,results FROM health.energy_runs ORDER BY local_day DESC,as_of DESC,created_at DESC LIMIT 90",
						)
					: [],
				energySelections: reg?.energy
					? await q(
							"SELECT source,created_at FROM health.energy_selections ORDER BY created_at DESC LIMIT 50",
						)
					: [],
				training: reg?.training
					? await q(
							"SELECT id,category,entity,body,created_at FROM health.training_history ORDER BY id DESC LIMIT 2000",
						)
					: [],
				models: reg?.lab
					? await q(
							"SELECT version,recovery,load,sleep,created_at FROM health.model_selections ORDER BY created_at DESC LIMIT 50",
						)
					: [],
				samples,
				dailyMetrics,
				checkins,
				workouts,
				diary,
				nutrition,
				aiConsents: ai,
				settings: settingsState.settings,
				bodyMeasurements: settingsState.measurements,
			};
		});

		if (format === "csv") {
			const escapeCsv = (v: unknown) => {
				const raw = String(v ?? "");
				const s = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
				return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
			};
			const lines = ["category,day,metric,value,unit,quality"];
			for (const s of bundle.samples) {
				lines.push(
					["sample", s.local_day, s.metric, s.value, s.unit, s.quality]
						.map(escapeCsv)
						.join(","),
				);
			}
			for (const d of bundle.dailyMetrics) {
				lines.push(
					["daily_metric", d.local_day, d.metric, d.value, d.unit, d.quality]
						.map(escapeCsv)
						.join(","),
				);
			}
			for (const m of bundle.bodyMeasurements) {
				for (const x of m.extra ?? [])
					lines.push(
						["body", m.measuredAt, x.name, x.cm, "cm", "reported"]
							.map(escapeCsv)
							.join(","),
					);
				if (m.weightKg !== null)
					lines.push(
						["body", m.measuredAt, "weightKg", m.weightKg, "kg", "reported"]
							.map(escapeCsv)
							.join(","),
					);
				if (m.bodyFatPct !== null)
					lines.push(
						["body", m.measuredAt, "bodyFatPct", m.bodyFatPct, "%", "reported"]
							.map(escapeCsv)
							.join(","),
					);
				if (m.waistCm !== null)
					lines.push(
						["body", m.measuredAt, "waistCm", m.waistCm, "cm", "reported"]
							.map(escapeCsv)
							.join(","),
					);
			}
			return new Response(lines.join("\n"), {
				status: 200,
				headers: {
					"Content-Type": "text/csv; charset=utf-8",
					"Content-Disposition": 'attachment; filename="health-os-export.csv"',
					"Cache-Control": "private, no-store",
				},
			});
		}

		return new Response(JSON.stringify(bundle, null, 2), {
			status: 200,
			headers: {
				"Content-Type": "application/json; charset=utf-8",
				"Content-Disposition": 'attachment; filename="health-os-export.json"',
				"Cache-Control": "private, no-store",
			},
		});
	} catch (error) {
		return handleError(error);
	}
}
