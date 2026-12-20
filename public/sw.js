// Refresh public artwork for the Health OS identity.
// No authenticated documents, requests with parameters or API responses in Cache Storage.
const cacheName = "health-os-public-v2";
const assets = [
	"/health.svg",
	"/health-180.png",
	"/health-192.png",
	"/health-512.png",
	"/landscape.svg",
	"/offline.html",
	"/offline.css",
];
self.addEventListener("install", (event) => {
	self.skipWaiting();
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
		req.headers.has("authorization")
	)
		return;
	if (!url.search && assets.includes(url.pathname)) {
		event.respondWith(
			caches
				.match(url.pathname, { cacheName })
				.then((hit) => hit || fetch(req)),
		);
	} else if (req.mode === "navigate" && !url.pathname.startsWith("/api/")) {
		event.respondWith(
			fetch(req).catch(
				async () =>
					(await caches.match("/offline.html", { cacheName })) ||
					Response.error(),
			),
		);
	}
});
