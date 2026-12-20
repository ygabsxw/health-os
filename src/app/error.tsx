"use client";

export default function AppError({
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	return (
		<main className="appBoundary">
			<h1>Algo saiu do esperado</h1>
			<p>Não foi possível carregar esta tela agora. Tente novamente.</p>
			<div className="boundaryActions">
				<button type="button" className="primary" onClick={reset}>
					Tentar novamente
				</button>
				<a href="/">Voltar ao início</a>
			</div>
		</main>
	);
}
