import type { NextConfig } from "next";

const config: NextConfig = {
	poweredByHeader: false,
	devIndicators: false,
	logging: false,
	serverExternalPackages: ["pg"],
	async headers() {
		return [
			{
				source: "/:path*",
				headers: [
					{ key: "X-Content-Type-Options", value: "nosniff" },
					{ key: "X-Frame-Options", value: "DENY" },
					{ key: "Referrer-Policy", value: "no-referrer" },
					{
						key: "Permissions-Policy",
						value: "camera=(self), microphone=(self), geolocation=()",
					},
					{
						key: "Strict-Transport-Security",
						value: "max-age=31536000; includeSubDomains",
					},
				],
			},
			{
				source: "/exercises/:path*",
				headers: [
					{
						key: "Cache-Control",
						value: "public, max-age=31536000, immutable",
					},
				],
			},
			{
				source: "/data/:path*",
				headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
			},
		];
	},
};
export default config;
