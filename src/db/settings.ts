import { HttpError } from "../server/security.ts";
import {
	type BodyMeasurement,
	type TokenMetadata,
	type UserSettingsBody,
	type UserSettingsState,
	userSettingsBody,
} from "../validation/settings.ts";
import type { Query } from "./connection.ts";
import { canonical } from "./records.ts";

const defaultBody: UserSettingsBody = userSettingsBody.parse({});

async function isSettingsSchemaReady(q: Query) {
	const [row] = await q<{ ready: boolean }>(
		`SELECT to_regclass('health.user_settings') IS NOT NULL
  AND to_regclass('health.body_measurements') IS NOT NULL AS ready`,
	);
	return !!row?.ready;
}

export async function loadUserMaxHr(q: Query): Promise<number | null> {
	const [reg] = await q<{ ready: boolean }>(
		"SELECT to_regclass('health.user_settings') IS NOT NULL AS ready",
	);
	if (!reg?.ready) return null;
	const [row] = await q<{ max_hr: number | null }>(
		`SELECT (body->'goals'->>'maxHr')::int AS max_hr
 FROM health.user_settings
 ORDER BY revision DESC LIMIT 1`,
	);
	const val = row?.max_hr;
	return typeof val === "number" &&
		Number.isFinite(val) &&
		val >= 120 &&
		val <= 230
		? Math.round(val)
		: null;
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

	const measurementRows = await q<{
		id: string;
		measured_at: string;
		body: {
			weightKg?: number | null;
			bodyFatPct?: number | null;
			waistCm?: number | null;
			note?: string;
		};
		created_at: string;
	}>(
		`SELECT id, measured_at::text AS measured_at, body, created_at::text AS created_at
 FROM health.body_measurements
 ORDER BY measured_at DESC, created_at DESC LIMIT 40`,
	);
	const measurements: BodyMeasurement[] = measurementRows.map((row) => ({
		id: row.id,
		measuredAt: row.measured_at,
		weightKg: row.body.weightKg ?? null,
		bodyFatPct: row.body.bodyFatPct ?? null,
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
		waistCm: number | null;
		note: string;
	},
): Promise<BodyMeasurement> {
	if (!(await isSettingsSchemaReady(q))) throw new HttpError(503);
	const body = {
		weightKg: input.weightKg,
		bodyFatPct: input.bodyFatPct,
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
		waistCm: stored.body.waistCm ?? null,
		note: stored.body.note ?? "",
		createdAt: stored.created_at,
	};
}
