import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { routes } from "./garmin.ts";

const site = "https://developer.garmin.com";
async function publicText(path: string) {
	const res = await fetch(site + path, {
		redirect: "error",
		signal: AbortSignal.timeout(20000),
	});
	assert.equal(res.status, 200);
	assert.ok(res.body);
	const chunks = [];
	let size = 0;
	for await (const chunk of res.body) {
		size += chunk.length;
		assert.ok(size <= 8 * 1024 * 1024);
		chunks.push(chunk);
	}
	return Buffer.concat(chunks).toString("utf8");
}

interface Schema {
	$ref?: string;
	items?: Schema;
	properties?: Record<string, Schema>;
}
interface Operation {
	parameters?: { name: string; in: string; required?: boolean }[];
	responses: Record<string, { content?: Record<string, { schema?: Schema }> }>;
}
interface Spec {
	info: { title: string; version: string };
	paths: Record<string, { get?: Operation }>;
	components: { schemas: Record<string, Schema> };
}

// Read only the embedded JSON string in the public documentation. Never execute the bundle.
export async function verifySpec() {
	const html = await publicText("/gc-developer-program/personal/swagger-docs/");
	const path = html.match(
		/src="(\/component---src-pages-gc-developer-program-personal-swagger-docs-js-[a-f0-9]+\.js)"/,
	)?.[1];
	assert.ok(path);
	const bundle = await publicText(path);
	const start = bundle.indexOf(
		'{"openapi":"3.0.1","info":{"title":"Garmin Connect Personal API"',
	);
	const end = bundle.indexOf("')", start);
	assert.ok(start >= 0 && end > start);
	const raw = bundle.slice(start, end).replace(/\\(['\\])/g, "$1");
	const spec: Spec = JSON.parse(raw);
	assert.equal(spec.info.title, "Garmin Connect Personal API");
	const day = "2000-01-01";
	let checked = 0;
	for (const [path, fields] of Object.values(routes(day))) {
		const url = new URL(path, site);
		const op = Object.entries(spec.paths).find(
			([template]) => template.replace(/\{[^}]+\}/g, day) === url.pathname,
		)?.[1].get;
		assert.ok(op);
		const params = op.parameters?.filter((p) => p.in === "query") ?? [];
		for (const key of url.searchParams.keys())
			assert.ok(params.some((p) => p.name === key));
		for (const p of params)
			if (p.required) assert.ok(url.searchParams.has(p.name));
		for (const field of fields.split(" ")) {
			let schema = op.responses["200"]?.content?.["application/json"]?.schema;
			for (const segment of field.split(".")) {
				assert.ok(schema);
				schema = schema.items ?? schema;
				if (schema.$ref)
					schema =
						spec.components.schemas[
							schema.$ref.replace("#/components/schemas/", "")
						];
				schema = schema?.properties?.[segment];
			}
			assert.ok(schema);
			checked++;
		}
	}
	return {
		publicDocs: true,
		version: spec.info.version,
		sha256: createHash("sha256").update(raw).digest("hex"),
		paths: Object.keys(spec.paths).length,
		verifiedRoutes: Object.keys(routes(day)).length,
		verifiedFields: checked,
	};
}
