import { database } from "@/db/connection";
import { sessionOwner } from "@/server/auth";
import { runGarminUiSync } from "@/server/sync";

export function POST(req: Request) {
	return runGarminUiSync(req, database, sessionOwner);
}
