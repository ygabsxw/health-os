import { database } from "@/db/connection";
import { sessionOwner } from "@/server/auth";
import { insights } from "@/server/insights";

export function GET(request: Request) {
	return insights(request, database, sessionOwner);
}
export const POST = GET;
