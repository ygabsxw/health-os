import Link from "next/link";
import { redirect } from "next/navigation";
import { localDay } from "@/engines/contracts";
import { sessionOwner } from "@/server/auth";
import { zone } from "@/server/lab";
import { Nutrition } from "./Nutrition";
import "../lab/lab.css";

export const dynamic = "force-dynamic";
export default async function NutritionPage() {
	if (!(await sessionOwner().catch(() => null))) redirect("/");
	return (
		<main className="lab">
			<header>
				<Link href="/">← Health OS</Link>
				<span>Área privada</span>
			</header>
			<section className="workspace">
				<h1>Nutrição</h1>
				<Nutrition today={localDay(new Date(), zone())} />
			</section>
		</main>
	);
}
