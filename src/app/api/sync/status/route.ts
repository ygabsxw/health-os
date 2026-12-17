import { database } from "@/db/connection";
import { getStatus } from "@/server/api";
import { sessionOwner } from "@/server/auth";
export function GET() {
	return getStatus(database, sessionOwner);
}
