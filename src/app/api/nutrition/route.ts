import { database } from "@/db/connection";
import { sessionOwner } from "@/server/auth";
import { nutrition } from "@/server/nutrition";

export function GET(request: Request) {
	return nutrition(request, database, sessionOwner);
}
export const POST = GET;
