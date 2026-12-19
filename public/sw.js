// Refresh public artwork for the new Health OS identity.
// No authenticated documents, requests with parameters or API responses in Cache Storage.
const cacheName = "health-os-public-v1";
const assets = [
	"/health.svg",
	"/health-180.png",
	"/health-192.png",
	"/health-512.png",
	"/landscape.svg",
	"/offline.html",
];
self.addEventListener("install", (event) => {
	event.waitUntil(
		caches
			.open(cacheName)
			.then((cache) =>
				cache.addAll(
					assets.map(
						(path) =>
							new Request(path, { credentials: "omit", redirect: "error" }),
					),
				),
			),
	);
});
self.addEventListener("activate", (event) => {
	event.waitUntil(
		(async () => {
			for (const name of await caches.keys()) {
				if (name.startsWith("health-os-public-") && name !== cacheName)
					await caches.delete(name);
			}
			await self.clients.claim();
		})(),
	);
});
self.addEventListener("fetch", (event) => {
	const req = event.request,
		url = new URL(req.url);
	if (
		req.method !== "GET" ||
		url.origin !== self.location.origin ||
		url.search ||
		req.headers.has("authorization")
	)
		return;
	if (assets.includes(url.pathname)) {
		event.respondWith(
			caches
				.match(url.pathname, { cacheName })
				.then((hit) => hit || fetch(req)),
		);
	} else if (req.mode === "navigate" && ["/", "/lab"].includes(url.pathname)) {
		event.respondWith(
			fetch(req).catch(
				async () =>
					(await caches.match("/offline.html", { cacheName })) ||
					Response.error(),
			),
		);
	}
});
