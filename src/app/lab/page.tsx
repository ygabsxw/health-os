import Link from "next/link";
import { redirect } from "next/navigation";
import { database } from "@/db/connection";
import { selection } from "@/db/lab";
import { initial, localDay, version } from "@/engines/contracts";
import { sessionOwner } from "@/server/auth";
import { maySave, zone } from "@/server/lab";
import { Lab } from "./Lab";
import "./lab.css";

export const dynamic = "force-dynamic";
export default async function LabPage() {
	const owner = await sessionOwner().catch(() => null);
	if (!owner) redirect("/");
	const preferences = await database(owner, selection).catch(() => null);
	return (
		<main className="lab">
			<header>
				<Link href="/">← Health OS</Link>
				<span>Área privada · v{version}</span>
			</header>
			<section className="workspace">
				<h1>Algorithm Lab</h1>
				<p>
					<Link href="/lab/calibracao">Abrir calibração pessoal →</Link>
				</p>
				<p>
					Compare os modelos antes de escolher o principal. Resultados
					experimentais, sem finalidade clínica.
				</p>
				<Lab
					timezone={zone()}
					today={localDay(new Date(), zone())}
					models={preferences?.models ?? initial}
					ready={preferences?.ready ?? false}
					save={maySave()}
					offline={!preferences}
				/>
			</section>
		</main>
	);
}
