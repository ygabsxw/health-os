"use client";

import { useState } from "react";

export function PasswordForm({ token }: { token?: string }) {
	const [message, setMessage] = useState("");
	const [busy, setBusy] = useState(false);
	return (
		<form
			method="post"
			onSubmit={async (event) => {
				event.preventDefault();
				if (busy) return;
				const form = event.currentTarget;
				const value = new FormData(form).get("value");
				setBusy(true);
				try {
					const response = await fetch("/api/auth/password", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify(
							token ? { token, newPassword: value } : { email: value },
						),
					});
					if (response.ok && token) {
						window.location.replace("/");
						return;
					}
					setMessage(
						response.ok
							? "Se houver uma conta com esse e-mail, confira sua caixa de entrada."
							: "Não foi possível concluir. Se o link expirou, solicite outro.",
					);
				} catch {
					setMessage("Serviço indisponível. Tente novamente em instantes.");
				} finally {
					setBusy(false);
				}
			}}
		>
			<label htmlFor="value">
				{token ? "Nova senha (mínimo de 12 caracteres)" : "E-mail da conta"}
			</label>
			<input
				id="value"
				name="value"
				required
				type={token ? "password" : "email"}
				autoComplete={token ? "new-password" : "email"}
				minLength={token ? 12 : undefined}
				maxLength={token ? 128 : 254}
			/>
			<button type="submit" className="primary" disabled={busy}>
				{token ? "Salvar senha" : "Enviar link"}
			</button>
			{message && <p role="status">{message}</p>}
		</form>
	);
}
