import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { localDay } from "@/engines/contracts";
import { sessionOwner } from "@/server/auth";
import { zone } from "@/server/lab";
import { SectionNav } from "../SectionNav";
import { Nutrition } from "./Nutrition";
import "../lab/lab.css";

export const dynamic = "force-dynamic";
export default async function NutritionPage({
	searchParams,
}: {
	searchParams: Promise<{ day?: string }>;
}) {
	if (!(await sessionOwner().catch(() => null))) redirect("/");
	const today = localDay(new Date(), zone());
	const day = z.iso.date().safeParse((await searchParams).day).data;
	const initialDay = day && day >= "1900-01-01" && day <= today ? day : today;
	return (
		<>
			<main className="lab">
				<header>
					<Link href="/">← Health OS</Link>
					<span>Área privada</span>
				</header>
				<section className="workspace">
					<h1>Nutrição</h1>
					<Nutrition key={initialDay} today={today} initialDay={initialDay} />
				</section>
			</main>
			<SectionNav active="/nutricao" />
		</>
	);
}
