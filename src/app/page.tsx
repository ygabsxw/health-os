import { zone } from "@/server/lab";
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
		<main>
			<header className="flex items-center justify-between">
				<div className="brand">
					<svg
						aria-hidden="true"
						viewBox="0 0 40 40"
						width="38"
						fill="none"
						stroke="currentColor"
						strokeLinecap="round"
						strokeLinejoin="round"
						strokeWidth="3.8"
					>
						<path d="M4 20h8l5-14 6 28 5-14h8" />
						<path d="M6 13a16 16 0 0 1 6-6M28 33a16 16 0 0 0 6-6" />
					</svg>
					Health OS
				</div>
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
			</header>
			<div className="stage">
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
