import { database } from "@/db/connection";
import { sessionOwner } from "@/server/auth";
import { labApi } from "@/server/lab";
export function POST(req: Request) {
	return labApi(req, "recompute", database, sessionOwner);
}
