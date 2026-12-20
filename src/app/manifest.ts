import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
	return {
		name: "Health OS",
		short_name: "Health OS",
		lang: "pt-BR",
		id: "/",
		start_url: "/",
		scope: "/",
		display: "standalone",
		theme_color: "#090b10",
		background_color: "#090b10",
		icons: [
			{ src: "/health-192.png", sizes: "192x192", type: "image/png" },
			{
				src: "/health-512.png",
				sizes: "512x512",
				type: "image/png",
				purpose: "any",
			},
			{
				src: "/health-512.png",
				sizes: "512x512",
				type: "image/png",
				purpose: "maskable",
			},
		],
	};
}
