// Synthetic smoke test only, valid behind Neon's Function ingress only.
// No job, secrets, database, health data or outbound calls.
export default {
	async fetch(request: Request): Promise<Response> {
		if (request.method !== "POST" || new URL(request.url).pathname !== "/")
			return new Response(null, { status: 404 });
		const id = request.headers.get("X-Neon-Trigger-Invocation-Id");
		if (!id) return new Response(null, { status: 401 });
		try {
			const event = await request.json();
			if (
				event?.version !== 1 ||
				event.invocation_id !== id ||
				event.trigger?.type !== "schedule" ||
				event.trigger.name !== "health-os-synthetic" ||
				typeof event.data?.scheduled_at !== "string" ||
				!Number.isFinite(Date.parse(event.data.scheduled_at))
			)
				throw Error();
			return new Response(null, { status: 204 });
		} catch {
			return new Response(null, { status: 400 });
		}
	},
};

export function budget(runsPerDay: number, days = 31) {
	const runs = runsPerDay * days;
	// Illustrative per-run assumptions, not a measured bill or an automatic spending cap.
	return {
		runs,
		cuHoursAtQuarterCU: ((runs * (300 + 5)) / 3600) * 0.25,
		githubLinuxUSDAtOneMinute: runs * 0.006,
	};
}
