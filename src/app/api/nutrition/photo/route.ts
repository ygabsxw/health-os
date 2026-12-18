import { database } from "@/db/connection";
import { sessionOwner } from "@/server/auth";
import { nutritionPhoto } from "@/server/nutrition-multimodal";

export function POST(request: Request) {
	return nutritionPhoto(request, database, sessionOwner);
}
