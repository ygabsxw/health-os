import {
	type RefObject,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import type { Draft } from "@/validation/training";

export type SessionClock = { start: number; running: number; elapsed: number };
export function snapshot(
	form: HTMLFormElement,
	kind: Draft["kind"],
	rows: number,
	clock?: SessionClock,
	restEnd = 0,
): Draft {
	const fields = Array.from(
		new FormData(form),
		([key, value]): [string, string] => [key, String(value)],
	);
	if (clock?.running) fields.push(["running", String(clock.running)]);
	if (restEnd > Date.now()) fields.push(["restEnd", String(restEnd)]);
	return {
		kind,
		rows:
			kind === "strength"
				? fields.filter(([k]) => k === "setIndex").length
				: rows,
		fields: fields.filter(([k, v]) => k !== "setIndex" && v !== ""),
		started: clock?.start,
		active: clock?.elapsed,
	};
}

// Use the private account's existing draft, never browser storage or the offline cache.
export function useActiveDraft(
	formRef: RefObject<HTMLFormElement | null>,
	enabled: boolean,
	kind: Draft["kind"],
	rows: number,
	clock: SessionClock | undefined,
	restEnd: number,
	onSaved: (data: Draft | null) => void,
) {
	const [status, setStatus] = useState("");
	const pending = useRef<Promise<void> | null>(null);
	const last = useRef("");
	const save = useCallback(
		(data: Draft | null) => {
			const body = JSON.stringify({
				category: "draft",
				key: "current",
				value: { data },
			});
			if (last.current === body) return pending.current;
			last.current = body;
			setStatus("Salvando…");
			async function write() {
				try {
					const response = await fetch("/api/workouts", {
						method: "PATCH",
						headers: { "Content-Type": "application/json" },
						body,
						keepalive: true,
					});
					if (!response.ok) throw Error();
					onSaved(data);
					if (last.current === body) setStatus(data ? "Progresso salvo" : "");
				} catch {
					if (last.current === body) {
						last.current = "";
						setStatus(
							data
								? "Sem confirmação. Guarde o rascunho antes de sair."
								: "Não foi possível arquivar o rascunho. Tente novamente.",
						);
					}
				}
			}
			const task = pending.current ? pending.current.then(write) : write();
			pending.current = task;
			return task;
		},
		[onSaved],
	);
	useEffect(() => {
		const form = formRef.current;
		if (!form || !enabled || !clock) return;
		let timer: number;
		function flush() {
			clearTimeout(timer);
			if (!form?.isConnected || form.querySelector("fieldset:disabled")) return;
			void save(snapshot(form, kind, rows, clock, restEnd));
		}
		function schedule() {
			clearTimeout(timer);
			timer = window.setTimeout(flush, 1600);
		}
		function leaving() {
			if (document.visibilityState === "hidden") flush();
		}
		function navigate(e: MouseEvent) {
			if (e.target instanceof Element && e.target.closest("a[href]")) flush();
		}
		schedule();
		form.addEventListener("input", schedule);
		form.addEventListener("click", schedule);
		document.addEventListener("click", navigate, true);
		document.addEventListener("visibilitychange", leaving);
		window.addEventListener("pagehide", flush);
		return () => {
			clearTimeout(timer);
			form.removeEventListener("input", schedule);
			form.removeEventListener("click", schedule);
			document.removeEventListener("click", navigate, true);
			document.removeEventListener("visibilitychange", leaving);
			window.removeEventListener("pagehide", flush);
		};
	}, [formRef, enabled, kind, rows, clock, restEnd, save]);
	return { status, save };
}
