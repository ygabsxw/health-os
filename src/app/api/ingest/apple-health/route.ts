import { database, ownerId } from "@/db/connection";
import { ingest } from "@/server/api";
export function POST(req: Request) {
	return ingest(req, "apple", database, ownerId);
}
