import Link from "next/link";
import { redirect } from "next/navigation";
import { database } from "@/db/connection";
import { selection } from "@/db/lab";
import { garminDaily, maxGarminHr } from "@/db/records";
import { modelSettings, profile } from "@/db/settings";
import { initial, localDay, shift, version } from "@/engines/contracts";
import { sessionOwner } from "@/server/auth";
import { maySave, zone } from "@/server/lab";
import { SectionNav } from "../SectionNav";
import { Lab } from "./Lab";
import "./lab.css";

export const dynamic = "force-dynamic";
export default async function LabPage() {
	const owner = await sessionOwner().catch(() => null);
	if (!owner) redirect("/");
	const now = new Date(),
		today = localDay(now, zone()),
		at = now.toISOString();
	const preferences = await database(owner, async (q) => {
		const [selectionState, { goals }, data, maxHr] = await Promise.all([
			selection(q),
			profile(q),
			garminDaily(q, shift(today, -29), today, at),
			maxGarminHr(q, at),
		]);
		return { ...selectionState, personal: modelSettings(goals, data, maxHr) };
	}).catch(() => null);
	return (
		<>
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
					<details className="banner">
						<summary>
							Energia e recuperação muscular · modelos paralelos
						</summary>
						<p>
							Energy Battery v1 · pontos por hora em intervalos de 15 minutos.
							Sono +8, repouso +2, rotina −1,5 e atividade de −3 a −10. A
							cobertura e a referência de início aparecem na curva.
						</p>
						<Link href="/energia">Comparar com Garmin ↗</Link>
						<p>
							Fadiga acumulada · decaimento exponencial por meia-vida ou linear
							em 48 h. Ajustes por grupo na tela muscular.
						</p>
						<Link href="/treinos#muscle-lab">
							Comparar modelos musculares ↗
						</Link>
					</details>
					<Lab
						personal={preferences?.personal}
						timezone={zone()}
						today={localDay(new Date(), zone())}
						models={preferences?.models ?? initial}
						ready={preferences?.ready ?? false}
						save={maySave()}
						offline={!preferences}
					/>
				</section>
			</main>
			<SectionNav active="/lab" />
		</>
	);
}
