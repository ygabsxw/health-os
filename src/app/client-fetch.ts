"use client";

/** Fetch wrapper that redirects back to `/` when the session expires (HTTP 401). */
export async function authFetch(
	input: RequestInfo | URL,
	init?: RequestInit,
): Promise<Response> {
	const response = await fetch(input, init);
	if (response.status === 401 && typeof window !== "undefined") {
		window.location.assign("/");
	}
	return response;
}
