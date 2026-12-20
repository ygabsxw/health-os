import type { muscleRows, Region } from "@/engines/muscle";

type Area = [Region, string];
// Draw one half around the spine. Each silhouette is mirrored around x=80.
const shared: Area[] = [
	["sideDelts", "M44 51Q29 53 29 76L38 69Z"],
	["forearms", "M24 108Q13 121 11 139L6 151L15 154Q34 125 32 108Z"],
	["abductors", "M51 137Q42 145 46 178L54 146Z"],
	["adductors", "M78 166L68 152L75 202Z"],
	["calves", "M52 236Q39 251 52 285L55 304H62L65 266Q72 251 65 235Z"],
];
const front: Area[] = [
	["frontDelts", "M56 51L45 51L37 74L44 79Q46 64 56 51Z"],
	["chest", "M78 61Q70 55 56 54L46 80Q66 94 78 82Z"],
	["biceps", "M36 74Q24 81 25 106L32 108Q43 96 43 82Z"],
	["triceps", "M29 80L22 100L24 106Q24 91 29 80Z"],
	["abs", "M78 88L63 89L63 104H78Z M78 106H63V120H78Z M78 122H63L78 157Z"],
	["abs", "M47 84L61 91L62 123L75 155L52 135L54 116Z"],
	[
		"quads",
		"M54 141Q36 182 53 226Q66 231 72 213L66 152Z M68 157L73 215L76 208Z",
	],
	["traps", "M72 40L52 49L73 54Z"],
];
const back: Area[] = [
	["traps", "M78 36L69 42L48 51Q65 56 78 94Z"],
	["rearDelts", "M40 67L45 52Q56 53 63 68L47 77Z"],
	["triceps", "M29 76L38 69L44 78Q43 93 32 108L24 105Z"],
	["lats", "M46 80L63 71L76 98L67 126L54 115Z"],
	["lumbar", "M78 100L68 127L54 117L52 136L78 143Z"],
	["glutes", "M53 137Q44 155 50 167Q62 176 78 164L78 146Z"],
	["hamstrings", "M50 170Q54 175 71 170L73 208L66 229L55 229Q47 195 50 170Z"],
];
const scales = {
	ready: ["#fd8078", "#f8bb65", "#7ccbe5", "#6ce1b9"],
	load: ["#73d5ca", "#79a4ff", "#b48af4", "#f485bb"],
};
type Row = ReturnType<typeof muscleRows>[number];
const rollups: Partial<Record<Region, Region[]>> = {
	shoulders: ["frontDelts", "sideDelts", "rearDelts"],
	back: ["lats", "traps", "lumbar"],
	arms: ["biceps", "triceps", "forearms"],
};
export function shadeTone(row: Row, load: boolean): number {
	const n = load ? row.week.sets : row.score;
	if (n === null || !row.recent.count) return 4;
	return (load ? [3, 7, 12] : [40, 65, 85]).filter((x) => n >= x).length;
}
export function shade(row: Row, load: boolean) {
	const tone = shadeTone(row, load);
	if (tone === 4) return "#475c60";
	return scales[load ? "load" : "ready"][tone];
}
function displayRow(rows: Row[], key: Region): Row | undefined {
	const direct = rows.find((r) => r.key === key);
	const parents = (Object.entries(rollups) as [Region, Region[]][])
		.filter(([, children]) => children.includes(key))
		.map(([parent]) => rows.find((r) => r.key === parent))
		.filter((r): r is Row => Boolean(r && r.recent.count > 0));
	if (!parents.length) return direct;
	if (!direct) return parents[0];
	if (direct.recent.count > 0) return direct;
	return parents.sort((a, b) => (a.score ?? 101) - (b.score ?? 101))[0];
}
export function Anatomy({
	rows,
	selected,
	onPick,
	load,
}: {
	rows: Row[];
	selected: Region;
	onPick: (k: Region) => void;
	load: boolean;
}) {
	const mode = load ? "load" : "ready";
	return (
		<div>
			<div className="anatomy">
				{[front, back].map((parts) => (
					<figure key={parts === front ? "front" : "back"}>
						<svg
							viewBox="0 0 160 330"
							role="img"
							aria-label={`Mapa muscular ${parts === front ? "anterior" : "posterior"}`}
						>
							<ellipse cx="80" cy="21" rx="15" ry="19" fill="#344a50" />
							{[false, true].map((mirror) => (
								<g
									key={String(mirror)}
									transform={
										mirror ? "translate(160 0) scale(-1 1)" : undefined
									}
								>
									<path
										fill="#344a50"
										d="M80 29H71L67 43L42 51Q27 55 28 78L22 108L7 150L2 170L10 175L18 154L34 110L46 82L53 119L45 155L51 232L54 305L43 320L44 325L65 323L66 302L69 233L79 167H80Z"
									/>
									{[...parts, ...shared].map(([key, d]) => {
										const row = displayRow(rows, key);
										if (!row) return null;
										const own = rows.find((r) => r.key === key);
										const label = own?.name ?? row.name;
										return (
											// biome-ignore lint/a11y/useSemanticElements: SVG path cannot be a native button element
											<path
												key={d}
												d={d}
												fill={shade(row, load)}
												stroke={key === selected ? "white" : "#162d31"}
												strokeWidth={key === selected ? 2 : 1.2}
												role="button"
												tabIndex={mirror ? -1 : 0}
												aria-label={label}
												aria-pressed={key === selected}
												onPointerUp={() => onPick(key)}
												onKeyDown={(e) => {
													if (e.key === "Enter" || e.key === " ") {
														e.preventDefault();
														onPick(key);
													}
												}}
											>
												<title>{label}</title>
											</path>
										);
									})}
								</g>
							))}
						</svg>
						<figcaption>
							{parts === front ? "Anterior" : "Posterior"}
						</figcaption>
					</figure>
				))}
			</div>
			<div className="muscle-legend">
				{[
					...(load
						? ["<3", "3–6,9", "7–11,9", "12+"]
						: ["<40%", "40–64%", "65–84%", "85%+"]),
					"Sem base",
				].map((label, i) => (
					<span key={label}>
						<i className={`swatch swatch-${mode}-${i}`} />
						{label}
					</span>
				))}
			</div>
		</div>
	);
}
