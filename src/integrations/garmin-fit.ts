import { Decoder, Stream } from "@garmin/fitsdk";

const MAX_FIT_BYTES = 8 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 64;
const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;

function isRawFit(bytes: Uint8Array) {
	return (
		bytes.byteLength >= 12 &&
		bytes[8] === 0x2e &&
		bytes[9] === 0x46 &&
		bytes[10] === 0x49 &&
		bytes[11] === 0x54
	);
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array | null> {
	const ds = new DecompressionStream("deflate-raw");
	const writer = ds.writable.getWriter();
	const copy = new Uint8Array(compressed.byteLength);
	copy.set(compressed);
	const writePromise = writer.write(copy).then(() => writer.close());
	const reader = ds.readable.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (total > MAX_FIT_BYTES) {
				await reader.cancel();
				return null;
			}
			chunks.push(value);
		}
		await writePromise;
	} catch {
		return null;
	}
	const out = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return out;
}

export async function extractFitFromZip(
	zipBytes: Uint8Array,
): Promise<Uint8Array | null> {
	if (zipBytes.byteLength > MAX_FIT_BYTES) return null;
	if (isRawFit(zipBytes)) return zipBytes;
	if (zipBytes.byteLength < 22) return null;

	const view = new DataView(
		zipBytes.buffer,
		zipBytes.byteOffset,
		zipBytes.byteLength,
	);
	const minOffset = Math.max(0, zipBytes.byteLength - 22 - 65535);
	let eocdOffset = -1;
	for (let i = zipBytes.byteLength - 22; i >= minOffset; i--) {
		if (view.getUint32(i, true) === EOCD_SIG) {
			eocdOffset = i;
			break;
		}
	}
	if (eocdOffset < 0) return null;

	const entryCount = view.getUint16(eocdOffset + 10, true);
	const cdSize = view.getUint32(eocdOffset + 12, true);
	const cdOffset = view.getUint32(eocdOffset + 16, true);
	if (
		entryCount === 0 ||
		entryCount > MAX_ZIP_ENTRIES ||
		cdOffset + cdSize > eocdOffset
	)
		return null;

	const decoder = new TextDecoder();
	let pos = cdOffset;
	for (let i = 0; i < entryCount; i++) {
		if (pos + 46 > cdOffset + cdSize || view.getUint32(pos, true) !== CD_SIG)
			return null;
		const flags = view.getUint16(pos + 8, true);
		const method = view.getUint16(pos + 10, true);
		const compressedSize = view.getUint32(pos + 20, true);
		const uncompressedSize = view.getUint32(pos + 24, true);
		const nameLen = view.getUint16(pos + 28, true);
		const extraLen = view.getUint16(pos + 30, true);
		const commentLen = view.getUint16(pos + 32, true);
		const localOffset = view.getUint32(pos + 42, true);
		if (pos + 46 + nameLen > cdOffset + cdSize) return null;

		const name = decoder.decode(
			zipBytes.subarray(pos + 46, pos + 46 + nameLen),
		);
		pos += 46 + nameLen + extraLen + commentLen;

		if (
			(flags & 1) !== 0 ||
			name.includes("\0") ||
			name.startsWith("/") ||
			name.includes("..") ||
			name.includes("\\") ||
			uncompressedSize > MAX_FIT_BYTES ||
			uncompressedSize > 100 * Math.max(1, compressedSize)
		)
			return null;

		if (name.endsWith("/") || !name.toLowerCase().endsWith(".fit")) continue;
		if (
			localOffset + 30 > cdOffset ||
			view.getUint32(localOffset, true) !== LFH_SIG
		)
			return null;

		const lfNameLen = view.getUint16(localOffset + 26, true);
		const lfExtraLen = view.getUint16(localOffset + 28, true);
		const dataStart = localOffset + 30 + lfNameLen + lfExtraLen;
		const dataEnd = dataStart + compressedSize;
		if (dataEnd > cdOffset) return null;

		const payload = zipBytes.subarray(dataStart, dataEnd);
		if (method === 0) return payload;
		if (method === 8) return inflateRaw(payload);
		return null;
	}
	return null;
}

export type DecodedFitHeartRate = {
	durationSeconds: number;
	maxHrObserved: number;
	samples: { second: number; bpm: number }[];
};

export async function decodeFitHeartRate(
	bytes: Uint8Array,
): Promise<DecodedFitHeartRate | null> {
	const fitBytes = await extractFitFromZip(bytes);
	if (!fitBytes || fitBytes.byteLength > MAX_FIT_BYTES) return null;

	const decoder = new Decoder(Stream.fromByteArray(fitBytes));
	if (!decoder.isFIT() || !decoder.checkIntegrity()) return null;
	const { messages, errors } = decoder.read();
	if (errors.length) return null;

	const raw: { t: number; bpm: number }[] = [];
	for (const rec of messages.recordMesgs ?? []) {
		if (
			rec.timestamp instanceof Date &&
			typeof rec.heartRate === "number" &&
			Number.isFinite(rec.heartRate) &&
			rec.heartRate > 0 &&
			rec.heartRate <= 300
		) {
			raw.push({ t: rec.timestamp.getTime(), bpm: Math.round(rec.heartRate) });
		}
	}
	if (raw.length < 2) return null;
	raw.sort((a, b) => a.t - b.t);

	const first = raw[0];
	if (!first) return null;
	const start = first.t;
	const ordered: { second: number; bpm: number }[] = [];
	let maxHrObserved = 0;
	let prev = -1;
	for (const point of raw) {
		const second = Math.round((point.t - start) / 1000);
		if (second <= prev || second > 86400) continue;
		prev = second;
		ordered.push({ second, bpm: point.bpm });
		if (point.bpm > maxHrObserved) maxHrObserved = point.bpm;
	}

	const last = ordered.at(-1);
	if (ordered.length < 2 || !last || last.second <= 0) return null;

	let samples = ordered;
	if (samples.length > 1200) {
		const step = Math.max(5, Math.min(25, Math.ceil(last.second / 1200)));
		const reduced: { second: number; bpm: number }[] = [];
		let nextKeep = -1;
		for (const item of ordered) {
			if (item.second >= nextKeep || item === last) {
				reduced.push(item);
				nextKeep = item.second + step;
			}
		}
		samples = reduced;
	}

	return {
		durationSeconds: last.second,
		maxHrObserved,
		samples,
	};
}
