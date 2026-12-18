import { database } from "@/db/connection";
import { sessionOwner } from "@/server/auth";
import { settingsHandler } from "@/server/settings";

export function GET(request: Request) {
	return settingsHandler(request, database, sessionOwner);
}
export const POST = GET;
