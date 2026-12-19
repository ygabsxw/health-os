import { database } from "@/db/connection";
import { sessionOwner } from "@/server/auth";
import { journalApi } from "@/server/journal";
export function GET(request: Request) {
	return journalApi(request, database, sessionOwner);
}
export const POST = GET;
