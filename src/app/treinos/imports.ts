import { SaxesParser } from "saxes";
import { localDay } from "../../engines/contracts.ts";
import { type Imported, imported } from "../../validation/training.ts";
import { appleWorkouts, timestamp } from "./apple.ts";

type Point = { lat: number; lon: number };
function meters(a: Point, b: Point) {
	const rad = Math.PI / 180;
	const h =
		Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
		Math.cos(a.lat * rad) *
			Math.cos(b.lat * rad) *
			Math.sin(((a.lon - b.lon) * rad) / 2) ** 2;
	return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}
function gpx(xml: string) {
	const parser = new SaxesParser({ xmlns: true });
	const path: string[] = [];
	let previous: Point | undefined,
		distanceM = 0,
		first = "",
		last = "",
		time = "",
		tracks = 0,
		timed = false;
	parser.on("doctype", () => {
		throw Error("doctype");
	});
	parser.on("opentag", ({ local, attributes }) => {
		path.push(local);
		if (path.length > 48) throw Error("depth");
		switch (path.join("/")) {
			case "gpx/trk":
				if (++tracks > 1) throw Error("multiple tracks");
				break;
			case "gpx/trk/trkseg":
				previous = undefined;
				break;
			case "gpx/trk/trkseg/trkpt": {
				const lat = Number(attributes.lat?.value),
					lon = Number(attributes.lon?.value);
				if (
					!attributes.lat?.value.trim() ||
					!attributes.lon?.value.trim() ||
					!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)
				)
					throw Error("coordinates");
				if (previous) distanceM += meters(previous, { lat, lon });
				previous = { lat, lon };
				timed = false;
				break;
			}
			case "gpx/trk/trkseg/trkpt/time":
				time = "";
				break;
		}
	});
	parser.on("text", (value) => {
		if (path.at(-1) === "time") time += value;
	});
	parser.on("closetag", () => {
		if (path.join("/") === "gpx/trk/trkseg/trkpt/time") {
			const iso = timestamp(time);
			if (!iso || iso < last || timed) throw Error("time");
			first ||= iso;
			last = iso;
			timed = true;
		}
		if (path.join("/") === "gpx/trk/trkseg/trkpt" && !timed)
			throw Error("missing time");
		path.pop();
	});
	parser.write(xml).close();
	return {
		start: first,
		seconds: (Date.parse(last) - Date.parse(first)) / 1000,
		distanceM: Math.round(distanceM),
		label: "Percurso GPX",
	};
}

async function fitSummary(data: Uint8Array) {
	const { Decoder, Stream } = await import("@garmin/fitsdk");
	const decoder = new Decoder(Stream.fromByteArray(data));
	if (!decoder.isFIT() || !decoder.checkIntegrity()) throw Error("integrity");
	const { messages, errors } = decoder.read();
	const sessions = messages.sessionMesgs;
	if (errors.length || !sessions?.length || sessions.length > 100)
		throw Error("sessions");
	return sessions.map((s) => {
		if (!(s.startTime instanceof Date)) throw Error("start");
		return {
			start: s.startTime.toISOString(),
			seconds: s.totalElapsedTime,
			activeSeconds: s.totalTimerTime,
			avgHr: s.avgHeartRate,
			maxHr: s.maxHeartRate,
			distanceM: s.totalDistance,
			calories: s.totalCalories,
			label:
				s.sport === "running"
					? "Corrida"
					: s.sport === "cycling"
						? "Ciclismo"
						: "Atividade FIT",
		};
	});
}

export async function readActivities(
	file: File,
	timezone: string,
): Promise<Imported[]> {
	const source = file.name.toLowerCase().split(".").at(-1);
	if (source !== "gpx" && source !== "fit") return appleWorkouts(file);
	if (file.size > 8 * 1024 * 1024) throw Error("size");
	const rows =
		source === "fit"
			? await fitSummary(new Uint8Array(await file.arrayBuffer()))
			: [gpx(await file.text())];
	return rows.map((row) => {
		const start = new Date(row.start);
		if (
			!row.seconds ||
			start.getTime() + row.seconds * 1000 > Date.now() ||
			start.getUTCFullYear() < 1900 ||
			("activeSeconds" in row &&
				row.activeSeconds !== undefined &&
				row.activeSeconds > row.seconds)
		)
			throw Error("duration");
		return imported.parse({
			...row,
			source,
			day: localDay(start, timezone),
			key: `${row.start}-${row.seconds}`,
		});
	});
}
