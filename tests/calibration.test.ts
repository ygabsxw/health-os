import { expect, test } from "vitest";
import { seal, unseal } from "../src/app/lab/calibracao/archive.ts";
import {
	evaluateEnergy,
	evaluateExperiment,
	experimentDays,
	predictEnergy,
} from "../src/engines/calibration.ts";
import { shift } from "../src/engines/contracts.ts";
import {
	type Experiment,
	emptyWorkspace,
} from "../src/validation/calibration.ts";

test("calibration freezes fitting before the final 30 days and ignores future records", () => {
	const today = "2026-07-01";
	const observations = Array.from({ length: 75 }, (_, index) => ({
		day: shift(today, index - 70),
		sleep: 300 + (index % 5) * 45,
		energy: 3 + ((index + 4) % 5) * 1.4,
	}));
	const result = evaluateEnergy(observations, today);
	expect(result.validationCount).toBe(30);
	expect(result.fitCount).toBe(39);
	expect(result.model?.validationMae).toBeLessThan(
		result.model?.baselineMae ?? 0,
	);
	expect(
		evaluateEnergy(
			observations.map((item) =>
				item.day >= today ? { ...item, energy: 0 } : item,
			),
			today,
		),
	).toEqual(result);
	const changed = evaluateEnergy(
		observations.map((item) =>
			item.day >= result.cutoff ? { ...item, energy: 0 } : item,
		),
		today,
	);
	expect(changed.model?.slope).toBe(result.model?.slope);
	expect(changed.model?.validationMae).not.toBe(result.model?.validationMae);
	expect(evaluateEnergy(observations.slice(-12), today).model).toBeNull();
	expect(predictEnergy(800, { slope: 10, intercept: 0 })).toBe(10);
});

test("experiment respects washout dates, uses complete matched pairs and ignores current days", () => {
	const plan: Experiment = {
		title: "Teste sintético",
		a: "A",
		b: "B",
		outcome: "Energia",
		start: "2026-05-01",
		duration: 2,
		washout: 1,
		orders: ["AB", "BA", "AB"],
		values: {},
	};
	const blocks = experimentDays(plan);
	expect(blocks[0]?.days).toEqual(["2026-05-01", "2026-05-02"]);
	expect(blocks[1]?.days[0]).toBe("2026-05-04");
	for (const block of blocks)
		for (const day of block.days) plan.values[day] = block.arm === "A" ? 4 : 6;
	expect(evaluateExperiment(plan, "2026-06-01")).toMatchObject({
		n: 3,
		estimate: 2,
		range: { min: 2, max: 2 },
	});
	expect(evaluateExperiment(plan, "2026-05-17")).toMatchObject({
		n: 2,
		estimate: null,
	});
	delete plan.values["2026-05-01"];
	expect(evaluateExperiment(plan, "2026-06-01")).toMatchObject({
		n: 2,
		estimate: null,
	});
});

test("private archive round-trips and rejects a wrong password or altered ciphertext", async () => {
	const password = "senha-sintetica-para-teste";
	const archive = await seal(emptyWorkspace, password);
	expect(await unseal(archive, password)).toEqual(emptyWorkspace);
	await expect(unseal(archive, "outra-senha-sintetica")).rejects.toThrow();
	const bytes = new Uint8Array(await archive.arrayBuffer());
	const last = bytes.length - 1;
	bytes[last] = (bytes[last] ?? 0) ^ 1;
	await expect(unseal(new Blob([bytes]), password)).rejects.toThrow();
}, 15000);
