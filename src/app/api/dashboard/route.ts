import { database } from "@/db/connection";
import { sessionOwner } from "@/server/auth";
import { dashboard } from "@/server/dashboard";
export function GET(request: Request) {
	return dashboard(request, database, sessionOwner);
}
