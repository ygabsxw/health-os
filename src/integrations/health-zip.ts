// Read only the Apple export entry. No paths are materialized or extracted.
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
	for (let i = 0; i < 8; i++)
		value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
	return value;
});
export async function healthXml(file: Blob, limit: number) {
	const tail = new DataView(await file.slice(-65557).arrayBuffer());
	let end = tail.byteLength - 22;
	while (
		end >= 0 &&
		(tail.getUint32(end, true) !== 0x06054b50 ||
			end + 22 + tail.getUint16(end + 20, true) !== tail.byteLength)
	)
		end--;
	if (end < 0 || tail.getUint32(end + 4, true) !== 0) throw Error("zip");
	const count = tail.getUint16(end + 10, true),
		length = tail.getUint32(end + 12, true),
		offset = tail.getUint32(end + 16, true);
	if (
		count > 30000 ||
		length > 8 * 1024 * 1024 ||
		offset + length !== file.size - tail.byteLength + end
	)
		throw Error("directory");
	const dir = new DataView(
		await file.slice(offset, offset + length).arrayBuffer(),
	);
	let pos = 0,
		found: number | undefined;
	for (let i = 0; i < count; i++) {
		if (dir.getUint32(pos, true) !== 0x02014b50) throw Error("entry");
		const n = dir.getUint16(pos + 28, true);
		const name = new TextDecoder().decode(
			new Uint8Array(dir.buffer, pos + 46, n),
		);
		if (/^(?:[^/]+\/)?(?:export|exportar)\.xml$/i.test(name)) {
			if (found !== undefined) throw Error("ambiguous");
			found = pos;
		}
		pos +=
			46 + n + dir.getUint16(pos + 30, true) + dir.getUint16(pos + 32, true);
	}
	if (pos !== length || found === undefined) throw Error("export");
	const method = dir.getUint16(found + 10, true),
		packed = dir.getUint32(found + 20, true),
		size = dir.getUint32(found + 24, true),
		crc = dir.getUint32(found + 16, true),
		local = dir.getUint32(found + 42, true);
	if (
		dir.getUint16(found + 8, true) & 1 ||
		(method !== 0 && method !== 8) ||
		!packed ||
		size > limit ||
		size > packed * 300
	)
		throw Error("compression");
	const header = new DataView(
		await file.slice(local, local + 30).arrayBuffer(),
	);
	const start =
		local + 30 + header.getUint16(26, true) + header.getUint16(28, true);
	if (
		header.getUint32(0, true) !== 0x04034b50 ||
		header.getUint16(8, true) !== method ||
		start + packed > offset
	)
		throw Error("header");
	const input = file.slice(start, start + packed).stream();
	const xml =
		method === 8
			? input.pipeThrough(new DecompressionStream("deflate-raw"))
			: input;
	let bytes = 0,
		checksum = -1;
	return xml.pipeThrough(
		new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
			transform(chunk, out) {
				bytes += chunk.byteLength;
				if (bytes > size) throw Error("size");
				for (const b of chunk)
					checksum = (checksum >>> 8) ^ (crcTable[(checksum ^ b) & 255] ?? 0);
				out.enqueue(chunk);
			},
			flush() {
				if (bytes !== size || ~checksum >>> 0 !== crc) throw Error("crc");
			},
		}),
	);
}
