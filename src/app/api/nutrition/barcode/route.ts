import { sessionOwner } from "@/server/auth";
import { nutritionBarcode } from "@/server/nutrition-multimodal";

export function POST(request: Request) {
	return nutritionBarcode(request, sessionOwner);
}
