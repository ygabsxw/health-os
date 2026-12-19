import { z } from "zod";
import { muscle } from "./workouts.ts";

export const periods = {
	morning: "Manhã",
	day: "Durante o dia",
	evening: "Noite",
	post: "Pós-treino",
};
export const ratings = {
	sleepQuality: "Qualidade do sono",
	energy: "Energia",
	fatigue: "Fadiga",
	mood: "Humor",
	stress: "Estresse",
	motivation: "Motivação",
	recovered: "Recuperação",
	soreness: "Dor muscular",
	drive: "Disposição",
	rpe: "Esforço (RPE)",
	performance: "Desempenho",
	difficulty: "Dificuldade",
};
const score = z.int().min(0).max(10).optional();
const feedback = z
	.strictObject({ muscle, soreness: score, fatigue: score })
	.refine((v) => v.soreness !== undefined || v.fatigue !== undefined);
const note = z.string().trim().max(2000).optional();
const checkin = z
	.strictObject({
		kind: z.literal("checkin"),
		period: z.enum(["morning", "day", "evening", "post"]),
		sleepQuality: score,
		energy: score,
		fatigue: score,
		mood: score,
		stress: score,
		motivation: score,
		recovered: score,
		soreness: score,
		drive: score,
		rpe: score,
		performance: score,
		difficulty: score,
		muscles: z
			.array(feedback)
			.min(1)
			.max(50)
			.refine((v) => new Set(v.map((m) => m.muscle)).size === v.length)
			.optional(),
		note,
	})
	.refine(({ kind, period, ...data }) =>
		Object.values(data).some((v) => v !== undefined && v !== ""),
	);
export const types = {
	boolean: "Sim ou não",
	number: "Quantidade",
	scale: "Escala de 0 a 10",
	duration: "Duração em minutos",
	time: "Horário",
	category: "Opções",
	text: "Texto",
	count: "Ocorrência",
};
export const groups = [
	"Sono",
	"Nutrição",
	"Hidratação",
	"Suplementos",
	"Recuperação",
	"Vida diária",
	"Treino",
	"Personalizado",
] as const;
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const title = z.string().trim().min(1).max(80);
const definition = z
	.strictObject({
		kind: z.literal("definition"),
		name: title,
		group: z.enum(groups),
		type: z.enum(Object.keys(types) as (keyof typeof types)[]),
		description: z.string().trim().max(240).optional(),
		unit: z.string().trim().max(16).optional(),
		options: z.array(title).min(2).max(20).optional(),
		favorite: z.boolean(),
		paused: z.boolean(),
		frequency: z.enum(["daily", "weekly", "flexible"]).optional(),
		reminder: clock.optional(),
		goal: z.string().trim().max(80).optional(),
	})
	.refine(
		(d) =>
			(d.type !== "category" ||
				(d.options && new Set(d.options).size === d.options.length)) &&
			(d.type !== "number" || !!d.unit),
	);
const event = z.strictObject({
	kind: z.literal("event"),
	habit: z.uuid(),
	value: z.union([
		z.boolean(),
		z.number().min(-1e6).max(1e6),
		z.string().trim().min(1).max(500),
	]),
	note,
});
export const change = z.strictObject({
	id: z.uuid(),
	revision: z.int().min(0).max(2147483646),
	day: z.iso.date(),
	time: clock,
	body: z.discriminatedUnion("kind", [definition, event, checkin]),
	deleted: z.boolean().optional(),
});
export type Change = z.infer<typeof change>;
export type Definition = z.infer<typeof definition>;
export type Habit = Definition & { id: string; revision: number };
export type Check = z.infer<typeof checkin>;
export type EventBody = z.infer<typeof event>;
export type Value = EventBody["value"];
export type Linked = {
	day: string;
	time?: string;
	source: string;
	label: string;
	href: string;
	modality?: string;
	energy?: number;
	fatigue?: number;
};
export type JournalData = {
	canSave: boolean;
	entries: Change[];
	links: Linked[];
	outcomes: Record<
		string,
		{
			hrv: number | null;
			rhr: number | null;
			sleep: number | null;
			recovery: number | null;
		}
	>;
};
export function validAnswer(d: Definition, value: Value) {
	switch (d.type) {
		case "boolean":
			return typeof value === "boolean";
		case "number":
			return typeof value === "number";
		case "duration":
			return typeof value === "number" && value >= 0 && value <= 1440;
		case "scale":
			return (
				typeof value === "number" &&
				Number.isInteger(value) &&
				value >= 0 &&
				value <= 10
			);
		case "time":
			return clock.safeParse(value).success;
		case "category":
			return typeof value === "string" && d.options?.includes(value);
		case "text":
			return typeof value === "string";
		case "count":
			return value === 1;
	}
}

// Stable ids let the owner edit built-ins without seeding private rows.
const presets: [
	string,
	Definition["group"],
	Definition["type"],
	string?,
	string[]?,
][] = [
	["Meditação", "Recuperação", "boolean"],
	["Cafeína", "Nutrição", "number", "mg"],
	["Tela na cama", "Sono", "boolean"],
	["Cochilo", "Sono", "duration"],
	["Dormir", "Sono", "time"],
	["Acordar", "Sono", "time"],
	["Rotina noturna", "Sono", "boolean"],
	["Última refeição", "Nutrição", "time"],
	["Refeição tardia", "Nutrição", "boolean"],
	["Açúcar", "Nutrição", "boolean"],
	["Outra bebida", "Hidratação", "number", "mL"],
	["Suplemento", "Suplementos", "text"],
	["Descanso", "Recuperação", "boolean"],
	["Respiração", "Recuperação", "duration"],
	["Alongamento", "Recuperação", "duration"],
	["Mobilidade", "Recuperação", "duration"],
	["Massagem", "Recuperação", "boolean"],
	["Sauna", "Recuperação", "duration"],
	["Álcool", "Vida diária", "number", "doses"],
	["Ao ar livre", "Vida diária", "duration"],
	["Exposição a telas", "Vida diária", "duration"],
	["Viagem", "Vida diária", "boolean"],
	["Quebra de rotina", "Vida diária", "text"],
	[
		"Treino planejado",
		"Treino",
		"category",
		undefined,
		["Musculação", "Cardio", "Jiu-Jitsu", "Descanso"],
	],
	["Cumpri o treino", "Treino", "boolean"],
	["Bebida com cafeína", "Nutrição", "text"],
];
export const builtins: Habit[] = presets.map(
	([name, group, type, unit, options], i) => ({
		id: `7728cfe0-3838-47fc-8625-${String(i + 1).padStart(12, "0")}`,
		revision: 0,
		kind: "definition",
		name,
		group,
		type,
		unit,
		options,
		paused: false,
		favorite: i < 3,
	}),
);
export function catalog(entries: Change[]) {
	const habits = new Map(builtins.map((h) => [h.id, h]));
	for (const { id, revision, body } of entries)
		if (body.kind === "definition") habits.set(id, { id, revision, ...body });
	return [...habits.values()].sort(
		(a, b) => Number(b.favorite) - Number(a.favorite),
	);
}
export function clockTime(instant: Date, zone: string) {
	return instant.toLocaleTimeString("pt-BR", {
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
		timeZone: zone,
	});
}
