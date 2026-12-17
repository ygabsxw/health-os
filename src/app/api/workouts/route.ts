import { database } from "@/db/connection";
import { sessionOwner } from "@/server/auth";
import { workouts } from "@/server/workouts";

export function GET(request: Request) {
	return workouts(request, database, sessionOwner);
}
export const POST = GET;

export const PATCH = GET;
