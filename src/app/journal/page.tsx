import { redirect } from "next/navigation";
import { z } from "zod";
import { localDay } from "@/engines/contracts";
import { sessionOwner } from "@/server/auth";
import { zone } from "@/server/lab";
import { SectionNav } from "../SectionNav";
import { Journal } from "./Journal";
import "./journal.css";
export const dynamic = "force-dynamic";
export default async function JournalPage({
	searchParams,
}: {
	searchParams: Promise<{ day?: string }>;
}) {
	if (!(await sessionOwner().catch(() => null))) redirect("/");
	const today = localDay(new Date(), zone());
	const { day } = await searchParams;
	return (
		<>
			<Journal
				today={today}
				zone={zone()}
				initial={
					day &&
					z.iso.date().safeParse(day).success &&
					day <= today &&
					day >= "1900-01-01"
						? day
						: today
				}
			/>
			<SectionNav active="/journal" />
		</>
	);
}
