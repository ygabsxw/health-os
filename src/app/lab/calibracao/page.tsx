import Link from "next/link";
import { redirect } from "next/navigation";
import { localDay } from "@/engines/contracts";
import { sessionOwner } from "@/server/auth";
import { zone } from "@/server/lab";
import { SectionNav } from "../../SectionNav";
import { Calibration } from "./Calibration";
import "../lab.css";

export const dynamic = "force-dynamic";
export default async function CalibrationPage() {
	if (!(await sessionOwner().catch(() => null))) redirect("/");
	return (
		<>
			<main className="lab">
				<header>
					<Link href="/lab">← Algorithm Lab</Link>
					<span>Área privada</span>
				</header>
				<section className="workspace">
					<h1>Calibração pessoal</h1>
					<Calibration today={localDay(new Date(), zone())} />
				</section>
			</main>
			<SectionNav active="/lab" />
		</>
	);
}
