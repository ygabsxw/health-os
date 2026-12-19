import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Encoder, Profile } from "@garmin/fitsdk";
import { expect, test } from "vitest";
import { readActivities } from "../src/app/treinos/imports.ts";
import { parseAppleHealthMetricsXml } from "../src/integrations/apple-xml.ts";
import { command } from "../src/validation/training.ts";

const zone = "America/Sao_Paulo";
test("Apple ZIP only reads export.xml with CRC validation and aggregate statistics", async () => {
	const dir = await mkdtemp(join(tmpdir(), "health-import-"));
	try {
		const xml =
			'<HealthData><Record type="HKQuantityTypeIdentifierStepCount" startDate="2025-01-01 10:00:00 -0300" endDate="2025-01-01 10:03:00 -0300" value="32" unit="count"/><Workout workoutActivityType="HKWorkoutActivityTypeRunning" startDate="2025-01-01 12:00:00 -0300" endDate="2025-01-01 12:30:00 -0300" duration="27" durationUnit="min"><WorkoutStatistics type="HKQuantityTypeIdentifierHeartRate" unit="count/min" average="149" maximum="182"/><WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" unit="km" sum="5"/></Workout></HealthData>';
		await writeFile(join(dir, "export.xml"), xml);
		await writeFile(join(dir, "other.xml"), "private");
		execFileSync("zip", ["-q", "test.zip", "other.xml", "export.xml"], {
			cwd: dir,
		});
		const bytes = await readFile(join(dir, "test.zip"));
		const zipped = () =>
			readActivities(new File([new Uint8Array(bytes)], "file.zip"), zone);
		const importMetrics = () =>
			parseAppleHealthMetricsXml(new Blob([new Uint8Array(bytes)]), {
				onBatch: async (records) => {
					sent += records.length;
				},
			});
		let sent = 0;
		await importMetrics();
		expect(sent).toBe(1);
		const result = await zipped();
		expect(result).toEqual(
			await readActivities(new File([xml], "file.xml"), zone),
		);
		expect(result[0]).toMatchObject({
			avgHr: 149,
			maxHr: 182,
			distanceM: 5000,
			activeSeconds: 1620,
			label: "Corrida",
		});
		bytes.writeUInt32LE(0, bytes.lastIndexOf(Buffer.from("PK\x01\x02")) + 16);
		await expect(zipped()).rejects.toThrow();
		await expect(importMetrics()).rejects.toThrow();
		expect(sent).toBe(1);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("GPX requires timestamps, omits locations and ignores gaps between segments", async () => {
	const segment = (hour: number, lat: number) =>
		`<trkseg><trkpt lat="${lat}" lon="0"><time>2025-01-01T0${hour}:00:00Z</time></trkpt><trkpt lat="${lat}" lon="0.001"><time>2025-01-01T0${hour}:05:00Z</time></trkpt></trkseg>`;
	const xml = `<gpx><trk><name>private</name>${segment(0, 0)}${segment(1, 1)}</trk></gpx>`;
	const parse = (s: string) =>
		readActivities(new File([s], "activity.gpx"), zone);
	const [item] = await parse(xml);
	expect(item).toMatchObject({
		source: "gpx",
		seconds: 3900,
		distanceM: 222,
		day: "2024-12-31",
	});
	expect(JSON.stringify(item)).not.toMatch(/private|lat|lon/);
	expect(command.safeParse({ category: "import", value: item }).success).toBe(
		true,
	);
	await expect(parse(xml.replace(/<time>.*?<\/time>/, ""))).rejects.toThrow();
	await expect(parse(`<!DOCTYPE gpx>${xml}`)).rejects.toThrow();
});

test("FIT checks integrity and reads only the summary", async () => {
	const encoder = new Encoder();
	const timestamp = new Date("2025-04-07T08:00:00Z");
	const { FILE_ID, SESSION } = Profile.MesgNum;
	if (FILE_ID === undefined || SESSION === undefined) throw Error();
	const meta = {
		mesgNum: FILE_ID,
		type: "activity",
		manufacturer: "development",
		product: 1,
		timeCreated: timestamp,
	};
	encoder.onMesg(FILE_ID, meta);
	const session = {
		mesgNum: SESSION,
		startTime: timestamp,
		totalElapsedTime: 100,
		totalTimerTime: 95,
		avgHeartRate: 120,
		maxHeartRate: 146,
	};
	encoder.onMesg(SESSION, session);
	const bytes = new Uint8Array(encoder.close());
	const read = () => readActivities(new File([bytes], "test.fit"), zone);
	expect((await read())[0]).toMatchObject({
		source: "fit",
		seconds: 100,
		activeSeconds: 95,
		avgHr: 120,
		maxHr: 146,
	});
	bytes[bytes.length - 1] = (bytes.at(-1) ?? 0) ^ 1;
	await expect(read()).rejects.toThrow();
});

test("XML streaming sends all samples above the old cap in bounded batches", async () => {
	const date = "2025-01-01 12:30:00 -0300";
	const xml = new Blob([
		"<HealthData>",
		...Array.from(
			{ length: 10001 },
			(_, i) =>
				`<Record type="HKQuantityTypeIdentifierStepCount" startDate="${date}" endDate="${date}" unit="count" value="${i}"/>`,
		),
		"</HealthData>",
	]);
	let count = 0;
	await parseAppleHealthMetricsXml(xml, {
		onBatch: async (records) => {
			expect(records.length).toBeLessThanOrEqual(200);
			count += records.length;
		},
	});
	expect(count).toBe(10001);
}, 15000);
