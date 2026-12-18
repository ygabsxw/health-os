import { database } from "@/db/connection";
import { aiCoach } from "@/server/ai";
import { sessionOwner } from "@/server/auth";

export function POST(request: Request) {
	return aiCoach(request, database, sessionOwner);
}
