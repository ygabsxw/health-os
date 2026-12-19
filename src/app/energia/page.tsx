import { redirect } from "next/navigation";
import { localDay } from "@/engines/contracts";
import { sessionOwner } from "@/server/auth";
import { zone } from "@/server/lab";
import { energyWindow } from "@/validation/energy";
import { SectionNav } from "../SectionNav";
import { Energy } from "./Energy";
import "./energy.css";

export const dynamic = "force-dynamic";
export default async function EnergyPage({
	searchParams,
}: {
	searchParams: Promise<{ day?: string }>;
}) {
	if (!(await sessionOwner().catch(() => null))) redirect("/");
	const today = localDay(new Date(), zone());
	const input = energyWindow.safeParse({ day: (await searchParams).day });
	const day =
		input.success &&
		input.data.day &&
		input.data.day <= today &&
		input.data.day >= "1900-02-01"
			? input.data.day
			: today;
	return (
		<>
			<Energy day={day} today={today} />
			<SectionNav active="/energia" />
		</>
	);
}
