import handler from "vinext/server/fetch-handler";
import { runScheduledGarminSync } from "./server/sync.ts";

export default {
	fetch(request: Request, env: unknown, ctx: unknown) {
		return handler.fetch(request, env, ctx);
	},
	scheduled(
		_controller: unknown,
		_env: unknown,
		ctx: { waitUntil(promise: Promise<unknown>): void },
	) {
		ctx.waitUntil(runScheduledGarminSync());
	},
};
