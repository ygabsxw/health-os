import { database } from "@/db/connection";
import { sessionOwner } from "@/server/auth";
import { labApi } from "@/server/lab";
export function GET(req: Request) {
	return labApi(req, "metrics", database, sessionOwner);
}
