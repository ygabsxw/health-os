import { useEffect, useState } from "react";
import {
	applyTrainingChange,
	type Command,
	importKey,
	type TrainingExtras,
} from "@/validation/training";
import type { Workout } from "@/validation/workouts";

type Library = TrainingExtras & {
	ready: boolean;
	canSave: boolean;
	items: Workout[];
};
const empty: Library = {
	ready: false,
	canSave: false,
	items: [],
	extended: false,
	originals: {},
	templates: [],
	imports: [],
	links: {},
};
async function read(signal?: AbortSignal): Promise<Library> {
	const res = await fetch("/api/workouts", { signal, cache: "no-store" });
	if (res.status === 401) window.location.replace("/");
	if (!res.ok) throw Error();
	return res.json();
}
export function useTraining() {
	const [library, setLibrary] = useState(empty);
	const [temporary, setTemporary] = useState<Workout[]>([]);
	const [local, setLocal] = useState<Command[]>([]);
	const [busy, setBusy] = useState(true);
	const [message, setMessage] = useState("");
	useEffect(() => {
		const controller = new AbortController();
		void read(controller.signal)
			.then(setLibrary)
			.catch(() => {
				if (!controller.signal.aborted)
					setMessage(
						"Banco indisponível. Os registros desta aba serão temporários.",
					);
			})
			.finally(() => {
				if (!controller.signal.aborted) setBusy(false);
			});
		return () => controller.abort();
	}, []);
	const persist = library.ready && library.canSave;
	const extras: TrainingExtras = {
		...library,
		templates: [...library.templates],
		imports: [...library.imports],
		links: { ...library.links },
	};
	const edits = new Map<string, Workout>();
	for (const action of local) {
		switch (action.category) {
			case "edit":
				edits.set(action.value.id, action.value);
				break;
			case "import":
				if (
					!extras.imports.some(
						(item) => importKey(item) === importKey(action.value),
					)
				)
					extras.imports.push(action.value);
				break;
			case "template":
			case "settings":
			case "plan":
			case "draft":
			case "classification":
				applyTrainingChange(extras, action);
				break;
			case "link":
				extras.links[action.key] = action.value;
				break;
		}
	}
	const records = [...temporary, ...library.items]
		.map((item) => edits.get(item.id) ?? item)
		.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
	async function change(actions: Command[]) {
		const localTarget = actions.some(
			(action) =>
				(action.category === "edit" &&
					temporary.some((item) => item.id === action.value.id)) ||
				(action.category === "link" &&
					(temporary.some((item) => item.id === action.value) ||
						local.some(
							(previous) =>
								(previous.category === "link" && previous.key === action.key) ||
								(previous.category === "import" &&
									importKey(previous.value) === action.key),
						))),
		);
		if (
			!persist ||
			!library.extended ||
			localTarget ||
			(!library.planning &&
				actions.some((a) =>
					["plan", "settings", "classification", "draft"].includes(a.category),
				))
		) {
			for (const action of actions) {
				if (action.category !== "link" || !action.value) continue;
				const source = action.key.split(":")[0];
				const other = Object.entries(extras.links).some(
					([key, target]) =>
						key !== action.key &&
						target === action.value &&
						key.startsWith(`${source}:`),
				);
				if (
					other ||
					(extras.links[action.key] &&
						extras.links[action.key] !== action.value)
				) {
					setMessage(
						"Desfaça o vínculo anterior antes de confirmar outro da mesma fonte.",
					);
					return false;
				}
			}
			setLocal((list) => [...list, ...actions]);
			setMessage("Alteração aplicada nesta aba.");
			return true;
		}
		setBusy(true);
		try {
			const res = await fetch("/api/workouts", {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(actions.length === 1 ? actions[0] : actions),
			});
			if (res.status === 401) {
				window.location.replace("/");
				return false;
			}
			if (!res.ok) throw Error();
			setMessage("Alteração salva.");
			return true;
		} catch {
			setMessage(
				"Alteração não confirmada. Atualize a página se outro registro já tiver sido vinculado ou editado.",
			);
			return false;
		} finally {
			try {
				setLibrary(await read());
			} catch {}
			setBusy(false);
		}
	}
	return {
		library,
		setLibrary,
		setTemporary,
		busy,
		setBusy,
		message,
		setMessage,
		persist,
		extras,
		records,
		change,
	};
}
