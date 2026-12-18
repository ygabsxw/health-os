import { database } from "@/db/connection";
import { sessionOwner } from "@/server/auth";
import { exportHandler } from "@/server/settings";

export function GET(request: Request) {
	return exportHandler(request, database, sessionOwner);
}
