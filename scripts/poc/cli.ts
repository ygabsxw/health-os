import { text } from "node:stream/consumers";
import { roundTrip, validate } from "./apple.ts";
import { benchmark } from "./db.ts";
import { inspect } from "./files.ts";
import { GarminDiagnostic, probe, routes } from "./garmin.ts";
import { budget } from "./schedule.ts";
import { verifySpec } from "./spec.ts";

async function run() {
	const [command, arg, name] = process.argv.slice(2);
	switch (command) {
		case "spec":
			return verifySpec();
		case "apple":
			return roundTrip(arg ?? "tests/fixtures/shortcut.synthetic.json");
		case "check":
			if (arg) return validate(arg);
			break;
		case "budget":
			return [1, 24, 96].map((runs) => budget(runs));
		case "db":
			return benchmark();
		case "files":
			if (arg) return inspect(arg);
			break;
		case "routes":
			return Object.keys(routes("2000-01-01"));
		case "garmin":
			if (arg && name && !process.stdin.isTTY)
				return probe(arg, name, await text(process.stdin));
			break;
	}
	throw Error();
}
try {
	const result = await run();
	if (result) console.log(JSON.stringify(result, null, 2));
	if (result && "success" in result && !result.success) process.exitCode = 1;
} catch (error) {
	if (error instanceof GarminDiagnostic) {
		console.error(
			JSON.stringify(
				{
					success: false,
					stage: error.stage,
					reason: error.reason,
					...(error.status === undefined ? {} : { status: error.status }),
				},
				null,
				2,
			),
		);
		process.exitCode = 1;
	} else {
		console.error(
			"POC interrompida. Confira argumentos, limites, formato e conectividade em docs/PHASE0.md. Detalhes privados omitidos.",
		);
		process.exitCode = 1;
	}
}
