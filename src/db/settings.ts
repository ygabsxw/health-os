import { defaults } from "../engines/contracts.ts";
import { median } from "../engines/daily.ts";
import { HttpError } from "../server/security.ts";
import {
	type BodyMeasurement,
	type TokenMetadata,
	type UserSettingsBody,
	type UserSettingsState,
	userSettingsBody,
} from "../validation/settings.ts";
import type { Query } from "./connection.ts";
import type { GarminDaySummary } from "./records.ts";
import { canonical } from "./records.ts";

const defaultBody: UserSettingsBody = userSettingsBody.parse({});

async function isSettingsSchemaReady(q: Query) {
	const [row] = await q<{ ready: boolean }>(
		`SELECT to_regclass('health.user_settings') IS NOT NULL
  AND to_regclass('health.body_measurements') IS NOT NULL AS ready`,
	);
	return !!row?.ready;
}

export async function profile(q: Query) {
	if (!(await isSettingsSchemaReady(q))) return defaultBody;
	const [row] = await q(
		"SELECT body FROM health.user_settings ORDER BY revision DESC LIMIT 1",
	);
	const result = userSettingsBody.safeParse(row?.body);
	return result.success ? result.data : defaultBody;
}
export async function loadUserMaxHr(q: Query) {
	return (await profile(q)).goals.maxHr;
}
export async function loadSettings(q: Query): Promise<{
	ready: boolean;
	settings: UserSettingsState;
	measurements: BodyMeasurement[];
	tokens: TokenMetadata[];
}> {
	const tokenRows = await q<{
		id: string;
		scope: "apple" | "garmin";
		created_at: string;
		expires_at: string;
		revoked_at: string | null;
	}>(
		`SELECT id, scope, created_at::text AS created_at, expires_at::text AS expires_at, revoked_at::text AS revoked_at
 FROM health.tokens
 ORDER BY created_at DESC LIMIT 10`,
	);
	const tokens: TokenMetadata[] = tokenRows.map((row) => ({
		id: row.id,
		scope: row.scope,
		createdAt: row.created_at,
		expiresAt: row.expires_at,
		revokedAt: row.revoked_at,
	}));

	if (!(await isSettingsSchemaReady(q))) {
		return {
			ready: false,
			settings: { revision: 0, ...defaultBody, updatedAt: null },
			measurements: [],
			tokens,
		};
	}

	const [settingsRow] = await q<{
		revision: number;
		body: unknown;
		created_at: string;
	}>(
		`SELECT revision, body, created_at::text AS created_at
 FROM health.user_settings
 ORDER BY revision DESC LIMIT 1`,
	);
	const parsed = settingsRow
		? userSettingsBody.safeParse(settingsRow.body)
		: null;
	const settings: UserSettingsState =
		settingsRow && parsed?.success
			? {
					revision: settingsRow.revision,
					...parsed.data,
					updatedAt: settingsRow.created_at,
				}
			: { revision: 0, ...defaultBody, updatedAt: null };

	const [tombstoneSchema] = await q<{ ready: boolean }>(
		"SELECT to_regclass('health.body_measurement_tombstones') IS NOT NULL AS ready",
	);
	const tombstoneFilter = tombstoneSchema?.ready
		? `WHERE NOT EXISTS (SELECT 1 FROM health.body_measurement_tombstones t WHERE t.owner_id=m.owner_id AND t.measurement_id=m.id)`
		: "";
	const measurementRows = await q<{
		id: string;
		measured_at: string;
		body: {
			weightKg?: number | null;
			bodyFatPct?: number | null;
			extra?: BodyMeasurement["extra"];
			waistCm?: number | null;
			note?: string;
		};
		created_at: string;
	}>(
		`SELECT m.id, m.measured_at::text AS measured_at, m.body, m.created_at::text AS created_at
 FROM health.body_measurements m
 ${tombstoneFilter}
 ORDER BY m.measured_at DESC, m.created_at DESC LIMIT 500`,
	);
	const measurements: BodyMeasurement[] = measurementRows.map((row) => ({
		id: row.id,
		measuredAt: row.measured_at,
		weightKg: row.body.weightKg ?? null,
		bodyFatPct: row.body.bodyFatPct ?? null,
		extra: row.body.extra,
		waistCm: row.body.waistCm ?? null,
		note: row.body.note ?? "",
		createdAt: row.created_at,
	}));

	return { ready: true, settings, measurements, tokens };
}

export async function saveUserSettings(
	q: Query,
	owner: string,
	previous: number,
	value: UserSettingsBody,
): Promise<UserSettingsState> {
	if (!(await isSettingsSchemaReady(q))) throw new HttpError(503);
	await q("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
		`${owner}:settings`,
	]);
	const [prior] = await q<{
		revision: number;
		body: unknown;
		created_at: string;
	}>(
		`SELECT revision, body, created_at::text AS created_at
 FROM health.user_settings
 ORDER BY revision DESC LIMIT 1`,
	);
	const encoded = canonical(value);
	if (prior && canonical(prior.body) === encoded) {
		return {
			revision: prior.revision,
			...value,
			updatedAt: prior.created_at,
		};
	}
	if ((prior?.revision ?? 0) !== previous) throw new HttpError(409);
	const revision = previous + 1;
	const [inserted] = await q<{ created_at: string }>(
		`INSERT INTO health.user_settings(owner_id, revision, body)
 VALUES($1, $2, $3::jsonb)
 RETURNING created_at::text AS created_at`,
		[owner, revision, encoded],
	);
	return {
		revision,
		...value,
		updatedAt: inserted?.created_at ?? new Date().toISOString(),
	};
}

export async function saveBodyMeasurement(
	q: Query,
	owner: string,
	input: {
		id: string;
		measuredAt: string;
		weightKg: number | null;
		bodyFatPct: number | null;
		extra?: BodyMeasurement["extra"];
		waistCm: number | null;
		note: string;
	},
): Promise<BodyMeasurement> {
	if (!(await isSettingsSchemaReady(q))) throw new HttpError(503);
	const body = {
		weightKg: input.weightKg,
		bodyFatPct: input.bodyFatPct,
		...(input.extra?.length ? { extra: input.extra } : {}),
		waistCm: input.waistCm,
		note: input.note,
	};
	const encoded = canonical(body);
	await q(
		`INSERT INTO health.body_measurements(owner_id, id, measured_at, body)
 VALUES($1, $2, $3::date, $4::jsonb)
 ON CONFLICT (owner_id, id) DO NOTHING`,
		[owner, input.id, input.measuredAt, encoded],
	);
	const [stored] = await q<{
		id: string;
		measured_at: string;
		body: typeof body;
		created_at: string;
	}>(
		`SELECT id, measured_at::text AS measured_at, body, created_at::text AS created_at
 FROM health.body_measurements
 WHERE id=$1`,
		[input.id],
	);
	if (
		!stored ||
		stored.measured_at !== input.measuredAt ||
		canonical(stored.body) !== encoded
	) {
		throw new HttpError(409);
	}
	return {
		id: stored.id,
		measuredAt: stored.measured_at,
		weightKg: stored.body.weightKg ?? null,
		bodyFatPct: stored.body.bodyFatPct ?? null,
		extra: stored.body.extra,
		waistCm: stored.body.waistCm ?? null,
		note: stored.body.note ?? "",
		createdAt: stored.created_at,
	};
}

export async function deleteBodyMeasurement(
	q: Query,
	owner: string,
	id: string,
) {
	const [schema] = await q<{ ready: boolean }>(
		"SELECT to_regclass('health.body_measurement_tombstones') IS NOT NULL AS ready",
	);
	if (!schema?.ready) throw new HttpError(503);
	await q(
		`INSERT INTO health.body_measurement_tombstones(owner_id, measurement_id)
 VALUES($1, $2::uuid) ON CONFLICT DO NOTHING`,
		[owner, id],
	);
	return { id, deleted: true as const };
}

export function modelSettings(
	goals: UserSettingsBody["goals"],
	garminByDay: Map<string, GarminDaySummary>,
	fitMaxHr: number | null,
) {
	const envMaxHr = Number(process.env.USER_MAX_HR);
	const observedHr = Math.max(
		fitMaxHr ?? 0,
		...[...garminByDay.values()].flatMap((g) =>
			g.activities.map((a) => a.avgHr ?? 0),
		),
	);
	const maxHr =
		Number.isFinite(envMaxHr) && envMaxHr >= 120 && envMaxHr <= 230
			? Math.round(envMaxHr)
			: (goals.maxHr ??
				(observedHr > 190 ? Math.min(220, Math.ceil(observedHr)) : 190));
	const restMedian = median(
		[...garminByDay.values()]
			.map((g) => g.restingHeartRate)
			.filter((n): n is number => n !== null && n < maxHr),
	);
	const cardioSettings = {
		...defaults,
		base: goals.sleepMinutes,
		minimum: Math.min(goals.sleepMinutes, defaults.minimum),
		maximum: Math.max(goals.sleepMinutes, defaults.maximum),
		zones: goals.zones ?? defaults.zones,
		maxHr,
		restHr: restMedian !== null ? Math.round(restMedian) : null,
		banister:
			goals.banister === undefined ? ("first" as const) : goals.banister,
		references: goals.references ?? {
			edwards: 100,
			exponential: 150,
			banister: 85,
		},
	};
	return cardioSettings;
}
