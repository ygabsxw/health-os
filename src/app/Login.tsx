"use client";
import { useState } from "react";
export function Login({ ready }: { ready: boolean }) {
	const [message, setMessage] = useState("");
	const [busy, setBusy] = useState(false);
	const [show, setShow] = useState(false);
	return (
		<form
			className="panel"
			method="post"
			action="/api/auth/login"
			onSubmit={async (event) => {
				event.preventDefault();
				if (busy || !ready) return;
				setBusy(true);
				const form = event.currentTarget;
				const fields = new FormData(form);
				const body = JSON.stringify({
					email: String(fields.get("email") ?? "").trim(),
					password: fields.get("password"),
				});
				setMessage("");
				try {
					const result = await fetch("/api/auth/login", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body,
						redirect: "error",
						cache: "no-store",
					});
					if (result.status === 204) {
						const session = await fetch("/api/auth/session", {
							cache: "no-store",
							credentials: "same-origin",
						});
						if (session.status === 204) {
							window.location.replace("/");
							return;
						}
						setMessage(
							window.location.protocol === "http:"
								? "O login foi aceito, mas a sessão não ficou ativa. No Mac, abra localhost na porta exibida pelo servidor de desenvolvimento. Para acesso pela rede local, use HTTPS."
								: "O login foi aceito, mas a sessão não ficou ativa. Confira se o Safari permite cookies para este site e tente novamente.",
						);
						setBusy(false);
						return;
					}
					switch (result.status) {
						case 403:
							setMessage(
								"Abra o endereço do Health OS diretamente e tente novamente. Para acesso pela rede local, use HTTPS.",
							);
							break;
						case 429:
							setMessage("Aguarde um minuto antes de tentar de novo.");
							break;
						case 400:
							setMessage("Confira o formato do e-mail e preencha a senha.");
							break;
						case 401:
							setMessage(
								"A conta não pôde entrar. Confira o e-mail e a senha do Health OS ou use o link de recuperação abaixo.",
							);
							break;
						default:
							setMessage(
								"Serviço de login indisponível. Tente novamente em instantes.",
							);
					}
				} catch {
					setMessage("Serviço indisponível. Tente novamente em instantes.");
				}
				const password = form.elements.namedItem("password");
				if (password instanceof HTMLInputElement) password.value = "";
				setShow(false);
				setBusy(false);
			}}
		>
			<h1>Entrar</h1>
			<p>Use sua conta para acessar o Health OS.</p>
			<fieldset disabled={!ready || busy}>
				<label htmlFor="email">E-mail</label>
				<input
					required
					id="email"
					name="email"
					type="email"
					autoComplete="username"
					autoCapitalize="none"
					spellCheck={false}
					placeholder="seu@email.com"
					maxLength={254}
				/>
				<label htmlFor="password">Senha</label>
				<div className="relative">
					<input
						required
						id="password"
						name="password"
						type={show ? "text" : "password"}
						autoComplete="current-password"
						placeholder="Digite sua senha"
						maxLength={256}
					/>
					<button
						className="reveal"
						type="button"
						aria-label={show ? "Ocultar senha" : "Mostrar senha"}
						onClick={() => setShow(!show)}
					>
						<svg
							viewBox="0 0 24 24"
							aria-hidden="true"
							width="21"
							fill="none"
							stroke="currentColor"
							strokeWidth="1.7"
						>
							<path d="M2 12Q12 -3 22 12Q12 27 2 12Z" />
							<circle cx="12" cy="12" r="3" />
							{show && <path d="M3 3L21 21" />}
						</svg>
					</button>
				</div>
				<button className="primary" type="submit">
					{busy ? "Entrando…" : "Entrar"}
					<span aria-hidden="true">→</span>
				</button>
			</fieldset>
			{!ready && (
				<p className="notice" role="status">
					Login desativado até configurar o Neon no arquivo{" "}
					<code>.env.local</code>.
				</p>
			)}
			{message && (
				<p className="notice" role="alert">
					{message}
				</p>
			)}
			{ready && (
				<p>
					<a href="/reset-password">Definir ou recuperar senha</a>
				</p>
			)}
		</form>
	);
}
