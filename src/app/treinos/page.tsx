import Link from "next/link";
import { redirect } from "next/navigation";
import { sessionOwner } from "@/server/auth";
import { zone } from "@/server/lab";
import { SectionNav } from "../SectionNav";
import { Training } from "./Training";
import "../lab/lab.css";
import "./training.css";

export const dynamic = "force-dynamic";
export default async function TrainingPage() {
	if (!(await sessionOwner().catch(() => null))) redirect("/");
	return (
		<>
			<main className="lab">
				<header>
					<Link href="/">← Health OS</Link>
					<span>Área privada</span>
				</header>
				<section className="workspace">
					<h1>Treinos</h1>
					<Training timezone={zone()} />
				</section>
			</main>
			<SectionNav active="/treinos" />
		</>
	);
}
