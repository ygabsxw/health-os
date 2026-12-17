import { database } from "@/db/connection";
import { sessionOwner } from "@/server/auth";
import { dashboard } from "@/server/dashboard";
export function POST(request: Request) {
	return dashboard(request, database, sessionOwner);
}
