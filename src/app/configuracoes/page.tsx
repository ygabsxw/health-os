import Link from "next/link";
import { redirect } from "next/navigation";
import { localDay } from "@/engines/contracts";
import { sessionOwner } from "@/server/auth";
import { zone } from "@/server/lab";
import { SectionNav } from "../SectionNav";
import { Settings } from "./Settings";
import "../lab/lab.css";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
	if (!(await sessionOwner().catch(() => null))) redirect("/");
	return (
		<>
			<main className="lab">
				<header>
					<Link href="/">← Health OS</Link>
					<span>Configurações</span>
				</header>
				<section className="workspace">
					<h1>Configurações pessoais</h1>
					<Settings today={localDay(new Date(), zone())} />
				</section>
			</main>
			<SectionNav active="/configuracoes" />
		</>
	);
}
