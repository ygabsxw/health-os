import { zone } from "@/server/lab";
import { Brand } from "./Brand";
import { Dashboard } from "./dashboard/Dashboard";
import "./dashboard/dashboard.css";
import { authClient, sessionOwner } from "@/server/auth";
import { Login } from "./Login";
export const dynamic = "force-dynamic";

export default async function Home({
	searchParams,
}: {
	searchParams: Promise<{ logout?: string }>;
}) {
	const owner = await sessionOwner().catch(() => null);
	if (owner) return <Dashboard timezone={zone()} />;
	return (
		<main className="access">
			<div className="cover">
				<Brand />
				<div className="intro">
					<strong>
						Seu corpo.
						<br />
						Seu ritmo.
					</strong>
					<p>Sono, treino e recuperação em um só lugar.</p>
				</div>
			</div>
			<div className="stage">
				<div className="privacy">
					<svg
						aria-hidden="true"
						width="17"
						viewBox="0 0 20 20"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.6"
					>
						<rect x="4" y="9" width="12" height="9" rx="2" />
						<path d="M6 9V6a4 4 0 0 1 8 0v3" />
					</svg>
					Acesso privado
				</div>

				{(await searchParams).logout === "local" && (
					<p role="alert" className="notice">
						Sessão removida neste navegador. Revogação remota não confirmada.
					</p>
				)}
				<Login ready={!!authClient()} />
			</div>
		</main>
	);
}
