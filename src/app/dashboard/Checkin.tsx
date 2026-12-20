import { useEffect, useRef, useState } from "react";
import type { Overview } from "@/engines/overview";
import {
	type Entry,
	questions,
	type Scores,
	scores,
} from "@/validation/checkin";
import { Icon } from "./ui";

const keys = Object.keys(questions) as (keyof Scores)[];
export function Ratings({ entry }: { entry: Entry }) {
	return (
		<dl className="ratings">
			{keys.map((k) => (
				<div key={k}>
					<dt>{questions[k]}</dt>
					<dd>
						{entry[k]}
						<small> / 10</small>
					</dd>
				</div>
			))}
		</dl>
	);
}
export function Checkin({
	current,
	today,
	persistence,
	done,
}: {
	current: Entry | null;
	today: string;
	persistence: Overview["persistence"];
	done: (entry: Entry) => void;
}) {
	const [draft, setDraft] = useState<Partial<Scores>>(
		current
			? {
					energy: current.energy,
					stress: current.stress,
					fatigue: current.fatigue,
					soreness: current.soreness,
				}
			: {},
	);
	const request = useRef<AbortController | null>(null);
	useEffect(() => () => request.current?.abort(), []);
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const save = persistence === "enabled";
	const sample = persistence === "demo";
	const ready = scores.safeParse(draft);
	return (
		<form
			className="tile checkinForm"
			onSubmit={async (e) => {
				e.preventDefault();
				if (busy || !ready.success) return;
				const body = {
					...ready.data,
					day: today,
					revision: current?.revision ?? 0,
				};
				if (!save) {
					done(body);
					return;
				}
				setBusy(true);
				setError("");
				try {
					const controller = new AbortController();
					request.current = controller;
					const res = await fetch("/api/checkin", {
						signal: controller.signal,
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify(body),
					});
					if (res.status === 401) {
						window.location.replace("/");
						return;
					}
					if (!res.ok) {
						setError(
							res.status === 409
								? "O dia ou o registro mudou. Atualize a página antes de editar."
								: "O registro não foi salvo. Confira sua conexão e tente novamente.",
						);
						return;
					}
					const { revision } = await res.json();
					if (!controller.signal.aborted) done({ ...body, revision });
				} catch {
					setError("Sem conexão. As respostas continuam no formulário.");
				} finally {
					setBusy(false);
				}
			}}
		>
			<div className="bar">
				<h2>Como você está hoje?</h2>
				<small>
					{keys.filter((k) => draft[k] !== undefined).length} de {keys.length}
				</small>
			</div>
			<p>
				{save
					? "As alterações ficam no histórico privado da conta."
					: sample
						? "Exemplo sintético. Suas escolhas serão descartadas ao sair da demonstração."
						: persistence === "migration"
							? "Migração 003 pendente. As respostas ficam só nesta tela até recarregar."
							: "Gravação remota bloqueada. As respostas ficam apenas na memória até sair ou recarregar."}
			</p>
			{keys.map((k) => (
				<fieldset key={k} disabled={busy}>
					<legend>
						<Icon
							name={
								k === "energy"
									? "bolt"
									: k === "stress"
										? "pulse"
										: k === "soreness"
											? "lift"
											: "sleep"
							}
							size={17}
						/>{" "}
						{questions[k]}
					</legend>
					<div className="choices">
						{Array.from({ length: 11 }, (_, n) => (
							<label key={String(n)}>
								<input
									type="radio"
									name={k}
									value={n}
									checked={draft[k] === n}
									onChange={() => setDraft({ ...draft, [k]: n })}
								/>
								<span data-filled={n < (draft[k] ?? 0)}>{n}</span>
							</label>
						))}
					</div>
					<div className="ends">
						<span>
							{k === "energy" ? "Sem energia" : "Nenhuma intensidade"}
						</span>
						<span>{k === "energy" ? "Máxima" : "Intensidade máxima"}</span>
					</div>
				</fieldset>
			))}
			{error && (
				<p className="warning" role="alert">
					{error}
				</p>
			)}
			<button type="submit" className="cta" disabled={!ready.success || busy}>
				{busy
					? "Salvando…"
					: save
						? "Salvar check-in"
						: sample
							? "Simular check-in"
							: "Aplicar nesta aba"}
				<Icon name="check" />
			</button>
		</form>
	);
}
