import { type Workspace, workspace } from "@/validation/calibration";

const marker = new TextEncoder().encode("HOS-CAL1");
const encoder = new TextEncoder();
export async function fingerprint(value: unknown) {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		encoder.encode(JSON.stringify(value)),
	);
	return Array.from(new Uint8Array(digest), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("");
}
async function key(password: string, salt: Uint8Array<ArrayBuffer>) {
	if (password.length < 12) throw Error("password");
	const material = await crypto.subtle.importKey(
		"raw",
		encoder.encode(password),
		"PBKDF2",
		false,
		["deriveKey"],
	);
	return crypto.subtle.deriveKey(
		{ name: "PBKDF2", hash: "SHA-256", salt, iterations: 600000 },
		material,
		{ name: "AES-GCM", length: 256 },
		false,
		["encrypt", "decrypt"],
	);
}
export async function seal(data: Workspace, password: string) {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const payload = encoder.encode(JSON.stringify(workspace.parse(data)));
	const bytes = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv, additionalData: marker },
		await key(password, salt),
		payload,
	);
	return new Blob([marker, salt, iv, bytes], {
		type: "application/octet-stream",
	});
}
export async function unseal(file: Blob, password: string) {
	if (file.size > 1024 * 1024 || file.size < 53) throw Error("size");
	const bytes = new Uint8Array(await file.arrayBuffer());
	if (!marker.every((byte, index) => bytes[index] === byte))
		throw Error("format");
	const offset = marker.length;
	const salt = bytes.slice(offset, offset + 16),
		iv = bytes.slice(offset + 16, offset + 28);
	const raw = await crypto.subtle.decrypt(
		{ name: "AES-GCM", iv, additionalData: marker },
		await key(password, salt),
		bytes.slice(offset + 28),
	);
	return workspace.parse(JSON.parse(new TextDecoder().decode(raw)));
}
