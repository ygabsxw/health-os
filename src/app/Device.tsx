"use client";
import { useEffect } from "react";
export function Device() {
	useEffect(() => {
		try {
			if (window.localStorage.getItem("health-os-theme") === "light") {
				document.documentElement.classList.add("daylight");
			}
		} catch {}
		if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
			void navigator.serviceWorker
				.register("/sw.js", { updateViaCache: "none" })
				.catch(() => {});
		}
		// Restore from the back/forward cache must revalidate the session.
		function restored(event: PageTransitionEvent) {
			if (event.persisted) window.location.reload();
		}
		window.addEventListener("pageshow", restored);
		return () => window.removeEventListener("pageshow", restored);
	}, []);
	return null;
}
