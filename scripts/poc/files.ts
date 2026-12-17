import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat } from "node:fs/promises";
import { extname } from "node:path";
import { crc32 } from "node:zlib";
import { Decoder, Stream } from "@garmin/fitsdk";
import { SaxesParser } from "saxes";
import { openPromise } from "yauzl";

const MiB = 1024 ** 2;
const maxXML = 2 * 1024 * MiB;
const maxFIT = 8 * MiB;
const metrics = new Map([
	["HKQuantityTypeIdentifierHeartRate", "heartRate"],
	["HKQuantityTypeIdentifierRestingHeartRate", "restingHeartRate"],
	["HKQuantityTypeIdentifierHeartRateVariabilitySDNN", "hrvSDNN"],
	["HKQuantityTypeIdentifierStepCount", "steps"],
	["HKQuantityTypeIdentifierActiveEnergyBurned", "activeEnergy"],
	["HKCategoryTypeIdentifierSleepAnalysis", "sleep"],
]);

export function decodeFitFile(data: Uint8Array) {
	if (data.byteLength > maxFIT) throw Error();
	const decoder = new Decoder(Stream.fromByteArray(data));
	if (!decoder.isFIT() || !decoder.checkIntegrity()) throw Error();
	const { messages, errors } = decoder.read();
	if (errors.length) throw Error();
	const records = messages.recordMesgs ?? [];
	const intervals: number[] = [];
	let previous: number | undefined;
	let nonIncreasing = 0;
	for (const record of records) {
		if (
			!Number.isFinite(record.heartRate) ||
			!(record.timestamp instanceof Date)
		)
			continue;
		const t = record.timestamp.getTime();
		if (previous !== undefined) {
			if (t > previous) intervals.push((t - previous) / 1000);
			else nonIncreasing++;
		}
		previous = t;
	}
	intervals.sort((a, b) => a - b);
	const mid = Math.floor(intervals.length / 2);
	const medianIntervalSeconds =
		intervals.length === 0
			? null
			: ((intervals[mid] ?? 0) +
					(intervals[Math.floor((intervals.length - 1) / 2)] ?? 0)) /
				2;
	return {
		medianIntervalSeconds,
		nonIncreasing,
		format: "fit",
		records: records.length,
		heartRate: records.some((r) => Number.isFinite(r.heartRate)),
		timestamp: records.some((r) => r.timestamp != null),
		gps: records.some((r) => r.positionLat != null && r.positionLong != null),
	};
}

export async function xml(chunks: AsyncIterable<Uint8Array>, gpx = false) {
	const parser = new SaxesParser();
	const decoder = new TextDecoder("utf-8", { fatal: true });
	let depth = 0,
		bytes = 0,
		missingInterval = 0,
		missingValue = 0,
		missingSource = 0;
	const counts: Record<string, number> = {};
	const units = new Set<string>();
	function increment(name: string) {
		counts[name] = (counts[name] ?? 0) + 1;
	}
	// Health exports can include an inline DTD. Never resolve any entities or external resources.
	parser.on("doctype", (dtd) => {
		if (dtd.length > 65536 || /<!ENTITY|\b(SYSTEM|PUBLIC)\b|%/i.test(dtd))
			throw Error();
	});
	parser.on("opentag", ({ name, attributes: a }) => {
		if (++depth > 48 || (depth === 1 && name !== (gpx ? "gpx" : "HealthData")))
			throw Error();
		if (gpx) {
			if (name === "trkpt") increment("routePoints");
			return;
		}
		if (name !== "Record" && name !== "Workout") return;
		const metric =
			name === "Workout" ? "workouts" : (metrics.get(a.type ?? "") ?? "other");
		increment(metric);
		if (!a.sourceName) missingSource++;
		if (
			!a.startDate ||
			!a.endDate ||
			![a.startDate, a.endDate].every(
				(d) => / [+-]\d{4}$/.test(d) && Number.isFinite(Date.parse(d)),
			) ||
			Date.parse(a.startDate) > Date.parse(a.endDate)
		)
			missingInterval++;
		if (metric === "other" || name === "Workout") return;
		if (
			!a.value ||
			(metric !== "sleep" && (!a.unit || !Number.isFinite(Number(a.value))))
		)
			missingValue++;
		const unit = a.unit;
		if (unit && ["count/min", "ms", "count", "kcal", "kJ"].includes(unit))
			units.add(`${metric}:${unit}`);
	});
	parser.on("closetag", () => depth--);
	for await (const chunk of chunks) {
		bytes += chunk.byteLength;
		if (bytes > maxXML) throw Error();
		parser.write(decoder.decode(chunk, { stream: true }));
	}
	parser.write(decoder.decode()).close();
	return {
		format: gpx ? "gpx" : "health",
		counts,
		units: [...units].sort(),
		missingInterval,
		missingSource,
		missingValue,
	};
}

export async function inspect(path: string) {
	const info = await lstat(path);
	if (!info.isFile() || info.size > maxXML) throw Error();
	const files: Array<
		ReturnType<typeof decodeFitFile> | Awaited<ReturnType<typeof xml>>
	> = [];
	const seen = new Set<string>();
	let duplicates = 0;
	async function inspectEntry(
		kind: string,
		input: AsyncIterable<Uint8Array>,
		expected?: number,
	) {
		const hash = createHash("sha256");
		async function* checked() {
			let crc = 0,
				total = 0;
			for await (const chunk of input) {
				total += chunk.byteLength;
				if (total > (kind === ".fit" ? maxFIT : maxXML)) throw Error();
				hash.update(chunk);
				crc = crc32(chunk, crc);
				yield chunk;
			}
			if (expected !== undefined && crc !== expected) throw Error();
		}
		async function decodeFit() {
			const chunks = [];
			for await (const chunk of checked()) chunks.push(chunk);
			return decodeFitFile(Buffer.concat(chunks));
		}
		const result =
			kind === ".fit"
				? await decodeFit()
				: await xml(checked(), kind === ".gpx");
		const digest = hash.digest("hex");
		if (seen.has(digest)) duplicates++;
		else {
			seen.add(digest);
			files.push(result);
		}
	}
	const ext = extname(path).toLowerCase();
	if (ext === ".zip") {
		const zip = await openPromise(path, {
			lazyEntries: true,
			strictFileNames: true,
			autoClose: false,
		});
		try {
			if (zip.entryCount > 2048) throw Error();
			let total = 0;
			const names = new Set<string>();
			for await (const entry of zip.eachEntry()) {
				const name = entry.fileName;
				total += entry.uncompressedSize;
				if (
					total > maxXML ||
					entry.uncompressedSize > 100 * Math.max(1, entry.compressedSize) ||
					entry.isEncrypted() ||
					entry.externalFileAttributes >>> 28 === 10 ||
					name.includes("\0") ||
					names.has(name) ||
					name.toLowerCase().endsWith(".zip")
				)
					throw Error();
				names.add(name);
				const kind = extname(name).toLowerCase();
				if (
					!/(^|\/)export(?:ar)?\.xml$/i.test(name) &&
					![".gpx", ".fit"].includes(kind)
				)
					continue;
				await inspectEntry(
					kind,
					await zip.openReadStreamPromise(entry),
					entry.crc32,
				);
			}
		} finally {
			zip.close();
		}
	} else if ([".xml", ".gpx", ".fit"].includes(ext)) {
		await inspectEntry(ext, createReadStream(path));
	}
	if (!files.length) throw Error();
	return { files, duplicates };
}
