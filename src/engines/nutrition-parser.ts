import type { FoodRecord } from "../validation/nutrition.ts";

export type ParsedMealCandidate = {
	rawText: string;
	matchedFood: { id: string; revision: number; name: string } | null;
	grams: number;
	estimated: boolean;
	confidence: number;
};

const STOPWORDS = new Set([
	"de",
	"da",
	"do",
	"das",
	"dos",
	"com",
	"sem",
	"em",
	"no",
	"na",
	"um",
	"uma",
	"uns",
	"umas",
	"para",
	"por",
	"ao",
	"a",
	"o",
	"e",
]);

function normalizeText(value: string) {
	return value
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLocaleLowerCase("pt-BR")
		.replace(/[^\p{L}\p{N}\s.,]/gu, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function tokenize(value: string) {
	return normalizeText(value)
		.split(" ")
		.filter((token) => token.length >= 2 && !STOPWORDS.has(token));
}

export function matchFoodInCatalog(
	query: string,
	catalog: readonly FoodRecord[],
): { food: FoodRecord; confidence: number } | null {
	const queryNorm = normalizeText(query);
	const queryTokens = tokenize(query);
	if (!queryTokens.length) return null;

	let best: { food: FoodRecord; score: number } | null = null;
	for (const food of catalog) {
		const candidates = [
			food.name,
			...(food.aliases
				? food.aliases.split(/[,;/|]+/).map((s) => s.trim())
				: []),
		].filter(Boolean);
		for (let idx = 0; idx < candidates.length; idx++) {
			const candidate = candidates[idx];
			if (!candidate) continue;
			const isPrimary = idx === 0;
			const nameNorm = normalizeText(candidate);
			if (nameNorm === queryNorm) {
				return { food, confidence: 1 };
			}
			const nameTokens = tokenize(candidate);
			if (!nameTokens.length) continue;

			let matches = 0;
			for (const qt of queryTokens) {
				const hit = nameTokens.some(
					(nt) =>
						nt === qt ||
						(qt.length >= 3 && (nt.startsWith(qt) || qt.startsWith(nt))),
				);
				if (hit) matches++;
			}
			if (!matches) continue;

			const queryCoverage = matches / queryTokens.length;
			const nameCoverage = matches / nameTokens.length;
			const phraseBonus = nameNorm.includes(queryNorm) ? 0.2 : 0;
			const firstTok = nameTokens[0] ?? "";
			const qTok = queryTokens[0] ?? "";
			const headBonus =
				isPrimary &&
				(firstTok === qTok ||
					(qTok.length >= 3 &&
						(firstTok.startsWith(qTok) || qTok.startsWith(firstTok))))
					? 0.1
					: 0;
			const rawScore =
				queryCoverage * 0.7 + nameCoverage * 0.3 + phraseBonus + headBonus;
			const score = Math.min(1, isPrimary ? rawScore : rawScore * 0.95);
			if (!best || score > best.score) {
				best = { food, score };
			}
		}
	}
	if (!best || best.score < 0.35) return null;
	return {
		food: best.food,
		confidence: Math.round(best.score * 100) / 100,
	};
}

function extractQuantity(clause: string): {
	grams: number;
	estimated: boolean;
	cleaned: string;
	unitQty?: number;
	isServingUnit?: boolean;
} {
	const unitMatch =
		/(\d+(?:[.,]\d+)?)\s*(kg|quilogramas?|g|gramas?|ml|l|litros?|colheres?(?:\s+de\s+(?:sopa|cha|café|cafe))?|xicaras?|xícaras?|unidades?|un|fatias?|ovos?|bananas?|macas?|maçãs?|potes?|copos?|scoops?|conchas?|porc(?:ao|ão|oes|ões))\b/i.exec(
			clause,
		);
	if (unitMatch) {
		const qty = Number((unitMatch[1] ?? "0").replace(",", "."));
		const unit = normalizeText(unitMatch[2] ?? "");
		let grams = 100;
		let estimated = true;
		let isServingUnit = false;
		if (unit === "kg" || unit.startsWith("quilograma")) {
			grams = qty * 1000;
			estimated = false;
		} else if (unit === "g" || unit.startsWith("grama")) {
			grams = qty;
			estimated = false;
		} else if (unit === "ml") {
			grams = qty;
			estimated = true;
		} else if (unit === "l" || unit.startsWith("litro")) {
			grams = qty * 1000;
			estimated = true;
		} else if (unit.startsWith("colher")) {
			grams =
				unit.includes("cha") || unit.includes("cafe") ? qty * 5 : qty * 15;
			isServingUnit = true;
		} else if (unit.startsWith("xicara") || unit.startsWith("copo")) {
			grams = qty * 200;
			isServingUnit = true;
		} else if (unit.startsWith("scoop")) {
			grams = qty * 30;
			isServingUnit = true;
		} else if (unit.startsWith("concha")) {
			grams = qty * 86;
			isServingUnit = true;
		} else if (unit.startsWith("ovo")) {
			grams = qty * 50;
			isServingUnit = true;
		} else if (unit.startsWith("fatia")) {
			grams = qty * 30;
			isServingUnit = true;
		} else if (unit.startsWith("banana") || unit.startsWith("maca")) {
			grams = qty * 100;
			isServingUnit = true;
		} else {
			grams = qty * 100;
			isServingUnit = true;
		}
		const cleaned =
			`${clause.slice(0, unitMatch.index)} ${clause.slice(unitMatch.index + unitMatch[0].length)}`.trim();
		const foodText =
			/^(ovo|banana|maca)/.test(unit) && cleaned.length < 3
				? `${unitMatch[2]} ${cleaned}`.trim()
				: cleaned;
		return {
			grams: Math.max(1, Math.min(3000, Math.round(grams))),
			estimated,
			cleaned: foodText,
			unitQty: qty,
			isServingUnit,
		};
	}

	const bareCount = /^\s*(\d+(?:[.,]\d+)?)\s+(.+)$/.exec(clause);
	if (bareCount) {
		const qty = Number((bareCount[1] ?? "1").replace(",", "."));
		const rest = bareCount[2] ?? clause;
		const restNorm = normalizeText(rest);
		const perUnit = restNorm.startsWith("ovo")
			? 50
			: restNorm.startsWith("banana") || restNorm.startsWith("maca")
				? 100
				: 100;
		return {
			grams: Math.max(1, Math.min(3000, Math.round(qty * perUnit))),
			estimated: true,
			cleaned: rest,
			unitQty: qty,
			isServingUnit: true,
		};
	}

	return { grams: 100, estimated: true, cleaned: clause };
}

export function parseMealTranscript(
	text: string,
	catalog: readonly FoodRecord[],
): ParsedMealCandidate[] {
	const clauses = text
		.split(/[,;\n+]+|\s+\be\b\s+/i)
		.map((part) => part.trim())
		.filter((part) => part.length >= 2);
	return clauses.slice(0, 12).map((rawText) => {
		const { grams, estimated, cleaned, unitQty, isServingUnit } =
			extractQuantity(rawText);
		const match = matchFoodInCatalog(cleaned || rawText, catalog);
		const servingGrams =
			isServingUnit && unitQty && match?.food.serving?.grams
				? Math.max(
						1,
						Math.min(3000, Math.round(unitQty * match.food.serving.grams)),
					)
				: grams;
		return {
			rawText,
			matchedFood: match
				? {
						id: match.food.id,
						revision: match.food.revision,
						name: match.food.name,
					}
				: null,
			grams: servingGrams,
			estimated,
			confidence: match?.confidence ?? 0,
		};
	});
}
