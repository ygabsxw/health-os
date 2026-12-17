import { z } from "zod";

const origin = "https://personal.connectapi.garmin.com";
const exchange =
	"/personalapitoken-service/personal-api/personal-api-key/token";

export class GarminDiagnostic extends Error {
	readonly stage: string;
	readonly reason: string;
	readonly status?: number;
	constructor(stage: string, reason: string, status?: number) {
		super(reason);
		this.stage = stage;
		this.reason = reason;
		this.status = status;
	}
}

// Subset of Garmin Connect Personal API OpenAPI 1.0.0. Never accept a URL from the caller.
export function routes(day: string) {
	z.iso.date().parse(day);
	return {
		hrv: [
			`/hrv-service/hrv/${day}`,
			"hrvSummary.lastNightAvg hrvSummary.lastNight5MinHigh hrvReadings.hrvValue hrvReadings.readingTimeGMT",
		],
		sleep: [
			`/sleep-service/sleep/dailySleep?date=${day}`,
			"sleepTimeSeconds deepSleepSeconds lightSleepSeconds remSleepSeconds awakeSleepSeconds averageRespirationValue averageSpO2Value sleepFromDevice",
		],
		heart: [
			`/wellness-service/wellness/dailyHeartRate?date=${day}`,
			"restingHeartRate heartRateValues heartRateValueDescriptors",
		],
		summary: [
			`/usersummary-service/usersummary/daily?calendarDate=${day}`,
			"restingHeartRate avgWakingRespirationValue averageStressLevel lastSyncTimestampGMT",
		],
		stress: [`/usersummary-service/stats/stress/daily/${day}/${day}`, "values"],
		oxygen: [
			`/wellness-service/wellness/daily/spo2acclimation/${day}`,
			"averageSpO2 spO2SingleValues spO2HourlyAverages",
		],
		battery: [
			`/wellness-service/wellness/bodyBattery/reports/daily?startDate=${day}&endDate=${day}`,
			"charged drained bodyBatteryValuesArray",
		],
		vo2: [
			`/metrics-service/metrics/maxmet/daily/${day}/${day}`,
			"generic.vo2MaxPreciseValue generic.vo2MaxValue cycling.vo2MaxValue rowing.vo2MaxValue",
		],
		activities: [
			`/activitylist-service/activities/search/activities?start=0&limit=5&startDate=${day}&endDate=${day}`,
			"activityId duration distance averageHR minTemperature maxTemperature",
		],
	} as const;
}

async function request(path: string, authorization: string) {
	const isTokenExchange = path === exchange;
	const stage = isTokenExchange ? "token" : "hrv_or_endpoint";
	let response: Response;
	try {
		response = await fetch(origin + path, {
			method: isTokenExchange ? "POST" : "GET",
			// Match the official curl example, which accepts any response media type.
			headers: {
				Authorization: authorization,
				Accept: "*/*",
			},
			cache: "no-store",
			// Workers rejects redirect:"error" without fetch_redirect_error; manual stops credential forwarding.
			redirect: "manual",
			signal: AbortSignal.timeout(15000),
		});
	} catch (error: unknown) {
		const isTimeout =
			error instanceof Error &&
			(error.name === "TimeoutError" || error.name === "AbortError");
		throw new GarminDiagnostic(stage, isTimeout ? "timeout" : "network_error");
	}
	const status = response.status;
	if ((status >= 300 && status < 400) || response.type === "opaqueredirect") {
		await response.body?.cancel();
		throw new GarminDiagnostic(stage, "unexpected_redirect", status);
	}
	if (status === 204) {
		await response.body?.cancel();
		return {
			status: 204,
			empty: true,
			retryAfter: false,
			retryHeader: null,
			data: undefined,
		};
	}
	if (!response.ok) {
		await response.body?.cancel();
		return {
			status,
			empty: false,
			retryAfter: response.headers.has("retry-after"),
			retryHeader: response.headers.get("retry-after"),
			data: undefined,
		};
	}
	if (
		(!isTokenExchange &&
			!response.headers
				.get("content-type")
				?.toLowerCase()
				.includes("application/json")) ||
		!response.body
	)
		throw new GarminDiagnostic(
			stage,
			"unexpected_content_type_or_empty_body",
			status,
		);
	let size = 0;
	const chunks: Uint8Array[] = [];
	for await (const chunk of response.body) {
		size += chunk.length;
		if (size > 4 * 1024 * 1024)
			throw new GarminDiagnostic(stage, "response_too_large", status);
		chunks.push(chunk);
	}
	if (isTokenExchange) {
		const value = Buffer.concat(chunks).toString("utf8").trim();
		if (
			!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value) ||
			value.length > 16384
		)
			throw new GarminDiagnostic(stage, "invalid_token_format", status);
		return { status, empty: false, data: value };
	}
	try {
		return {
			status,
			empty: false,
			data: JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown,
		};
	} catch {
		throw new GarminDiagnostic(stage, "invalid_json", status);
	}
}

function resolveEndpoint(day: string, name: string) {
	let endpoints: ReturnType<typeof routes>;
	try {
		endpoints = routes(day);
	} catch {
		throw new GarminDiagnostic("input", "invalid_date");
	}
	if (!Object.hasOwn(endpoints, name))
		throw new GarminDiagnostic("input", "invalid_endpoint");
	return endpoints[name as keyof typeof endpoints];
}

export async function exchangeToken(key: string) {
	if (!/^[!-~]{1,4096}$/.test(key))
		throw new GarminDiagnostic("input", "invalid_key_format");
	const res = await request(exchange, `ApiKey ${key}`);
	if (res.data !== undefined && typeof res.data !== "string")
		throw new GarminDiagnostic("token", "invalid_token_format", res.status);
	return {
		status: res.status,
		token: res.data,
		retryAfter: "retryAfter" in res ? res.retryAfter : false,
		retryHeader: "retryHeader" in res ? res.retryHeader : null,
		empty: res.empty,
	};
}

export async function fetchEndpoint(day: string, name: string, token: string) {
	const [path, fields] = resolveEndpoint(day, name);
	return {
		fields,
		response: await request(path, `Bearer ${token}`),
	};
}

export async function download(day: string, name: string, key: string) {
	const [, fields] = resolveEndpoint(day, name);
	const exchanged = await exchangeToken(key);
	if (!exchanged.token)
		return {
			tokenStatus: exchanged.status,
			fields,
			response: {
				status: exchanged.status,
				empty: exchanged.empty,
				retryAfter: exchanged.retryAfter,
				retryHeader: exchanged.retryHeader,
				data: undefined,
			},
			exchanged: false,
		};
	const endpoint = await fetchEndpoint(day, name, exchanged.token);
	return {
		tokenStatus: exchanged.status,
		fields: endpoint.fields,
		response: endpoint.response,
		exchanged: true,
	};
}
