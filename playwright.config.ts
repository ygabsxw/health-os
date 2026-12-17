import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3213";
export default defineConfig({
	testDir: "./e2e",
	workers: 1,
	reporter: "list",
	use: {
		baseURL,
		channel: process.platform === "darwin" ? "chrome" : undefined,
		trace: "off",
		screenshot: "off",
		video: "off",
	},
	webServer: {
		command: "npm run start -- -p 3213",
		url: baseURL,
		reuseExistingServer: false,
		env: {
			ENABLE_NEON_AUTH: "false",
			ENABLE_GARMIN: "false",
			ENABLE_NEON_DB: "false",
			DATABASE_URL: "",
			APP_ORIGIN: baseURL,
		},
	},
});
