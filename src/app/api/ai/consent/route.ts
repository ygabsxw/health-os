import { database } from "@/db/connection";
import { aiConsent } from "@/server/ai";
import { sessionOwner } from "@/server/auth";

export function GET(request: Request) {
	return aiConsent(request, database, sessionOwner);
}
export const POST = GET;
