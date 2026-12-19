import { database } from "@/db/connection";
import { sessionOwner } from "@/server/auth";
import { energyApi } from "@/server/energy";
export function GET(request: Request) {
	return energyApi(request, database, sessionOwner);
}
export function POST(request: Request) {
	return energyApi(request, database, sessionOwner);
}
