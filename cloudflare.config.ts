import { bindings, defineConfig, defineWorker, triggers } from "cf/config";

export default defineConfig({
	worker: defineWorker({
		name: "health-os",
		entrypoint: "./src/worker.ts",
		compatibilityDate: "2026-12-17",
		compatibilityFlags: ["nodejs_compat"],
		assets: {
			htmlHandling: "none",
			notFoundHandling: "none",
			runWorkerFirst: [
				"/*",
				"!/_next/static/*",
				"!/*/_next/static/*",
				"!/exercises/*",
				"!/data/*",
				"!/health-180.png",
				"!/health-192.png",
				"!/health-512.png",
				"!/health.svg",
				"!/landscape.svg",
				"!/sw.js",
				"!/offline.html",
				"!/offline.css",
			],
		},
		triggers: [triggers.scheduled({ schedule: "17 10,14,19,1 * * *" })],
		env: {
			ASSETS: bindings.assets(),
			ALLOW_REMOTE_HEALTH: bindings.text("true"),
			APP_TIMEZONE: bindings.text("America/Sao_Paulo"),
			ENABLE_GARMIN: bindings.text("true"),
			ENABLE_NEON_AUTH: bindings.text("true"),
			ENABLE_NEON_DB: bindings.text("true"),
		},
	}),
});
