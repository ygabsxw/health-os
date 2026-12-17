import { PasswordForm } from "./PasswordForm";

export default async function PasswordPage({
	searchParams,
}: {
	searchParams: Promise<{ token?: string; error?: string }>;
}) {
	const { token, error } = await searchParams;
	return (
		<main>
			<div className="stage">
				<section className="panel">
					<h1>Definir senha</h1>
					{error && <p>Solicite um novo link para definir sua senha.</p>}
					<PasswordForm
						token={typeof token === "string" && !error ? token : undefined}
					/>
					<p>
						<a href="/">Voltar ao login</a>
					</p>
				</section>
			</div>
		</main>
	);
}
