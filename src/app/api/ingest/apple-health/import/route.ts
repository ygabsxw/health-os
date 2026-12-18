import { database } from "@/db/connection";
import { appleXmlImport } from "@/server/apple-import";
import { sessionOwner } from "@/server/auth";

export function POST(request: Request) {
	return appleXmlImport(request, database, sessionOwner);
}
