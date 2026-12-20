import Link from "next/link";

export default function NotFound() {
	return (
		<main className="appBoundary">
			<h1>Página não encontrada</h1>
			<p>O endereço acessado não existe ou foi movido.</p>
			<div className="boundaryActions">
				<Link href="/" className="primary">
					Voltar ao painel
				</Link>
			</div>
		</main>
	);
}
