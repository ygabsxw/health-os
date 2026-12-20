import Link from "next/link";
import { redirect } from "next/navigation";
import { localDay } from "@/engines/contracts";
import { sessionOwner } from "@/server/auth";
import { zone } from "@/server/lab";
import { SectionNav } from "../SectionNav";
import { Insights } from "./Insights";
import "../lab/lab.css";

export const dynamic = "force-dynamic";
export default async function InsightsPage() {
	if (!(await sessionOwner().catch(() => null))) redirect("/");
	return (
		<>
			<main className="lab">
				<header>
					<Link href="/">← Health OS</Link>
					<span>Área privada</span>
				</header>
				<section className="workspace">
					<h1>Insights</h1>
					<Insights today={localDay(new Date(), zone())} />
					<div className="relatedLinks">
						<Link href="/journal">Registrar no diário ↗</Link>
						<Link href="/journal#impact">Impacto dos hábitos ↗</Link>
						<Link href="/?view=calendar">Histórico ↗</Link>
					</div>
				</section>
			</main>
			<SectionNav active="/insights" />
		</>
	);
}
