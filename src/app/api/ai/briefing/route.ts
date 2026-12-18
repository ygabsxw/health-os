import { database } from "@/db/connection";
import { aiBriefing } from "@/server/ai";
import { sessionOwner } from "@/server/auth";

export function GET(request: Request) {
	return aiBriefing(request, database, sessionOwner);
}
