"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
	type ParsedMealCandidate,
	parseMealTranscript,
} from "@/engines/nutrition-parser";
import type { Food, FoodRecord } from "@/validation/nutrition";

import { Icon } from "../dashboard/ui";

type Mode = "voice" | "barcode" | "photo";

type BarcodeResult = {
	found: boolean;
	code: string;
	food: Food | null;
	suggestedGrams: number | null;
};

type EditableCandidate = ParsedMealCandidate & {
	key: string;
	foodKey: string;
};

type SpeechRecognitionInstance = {
	lang: string;
	interimResults: boolean;
	maxAlternatives: number;
	onresult:
		| ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void)
		| null;
	onerror: (() => void) | null;
	onend: (() => void) | null;
	start: () => void;
};

function toEditable(
	items: ParsedMealCandidate[],
	prefix: string,
): EditableCandidate[] {
	return items.map((item, idx) => ({
		...item,
		key: `${prefix}-${item.rawText}-${idx}`,
		foodKey: item.matchedFood
			? `${item.matchedFood.id}:${item.matchedFood.revision}`
			: "",
	}));
}

async function readFileBase64(file: File): Promise<{
	mimeType: "image/jpeg" | "image/png" | "image/webp";
	base64: string;
}> {
	const mimeType =
		file.type === "image/png"
			? "image/png"
			: file.type === "image/webp"
				? "image/webp"
				: "image/jpeg";
	const dataUrl = await new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result ?? ""));
		reader.onerror = () => reject(Error("read_failed"));
		reader.readAsDataURL(file);
	});
	const comma = dataUrl.indexOf(",");
	return {
		mimeType,
		base64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
	};
}

export function MultimodalIntake({
	catalog,
	disabled,
	onApplyItems,
	onSaveBarcodeFood,
}: {
	catalog: readonly FoodRecord[];
	disabled: boolean;
	onApplyItems: (
		mealName: string,
		items: Array<{ foodId: string; foodRevision: number; grams: number }>,
	) => void;
	onSaveBarcodeFood: (food: Food, grams: number) => Promise<void>;
}) {
	const [open, setOpen] = useState(false);
	const [tab, setTab] = useState<Mode>("voice");
	const [transcript, setTranscript] = useState("");
	const [listening, setListening] = useState(false);
	const [candidates, setCandidates] = useState<EditableCandidate[]>([]);
	const [barcode, setBarcode] = useState("");
	const [barcodeBusy, setBarcodeBusy] = useState(false);
	const [barcodeResult, setBarcodeResult] = useState<BarcodeResult | null>(
		null,
	);
	const [barcodeGrams, setBarcodeGrams] = useState(100);
	const [consentPhoto, setConsentPhoto] = useState(false);
	const [photoBusy, setPhotoBusy] = useState(false);
	const [cameraOpen, setCameraOpen] = useState(false);
	const videoRef = useRef<HTMLVideoElement>(null);
	const streamRef = useRef<MediaStream | null>(null);
	const scanTimerRef = useRef<number | null>(null);

	const stopCamera = useCallback(() => {
		if (scanTimerRef.current !== null) {
			window.clearInterval(scanTimerRef.current);
			scanTimerRef.current = null;
		}
		for (const track of streamRef.current?.getTracks() ?? []) track.stop();
		streamRef.current = null;
		setCameraOpen(false);
	}, []);

	useEffect(() => stopCamera, [stopCamera]);

	async function startCameraScan() {
		type BarcodeDetectorCtor = new (options?: {
			formats?: string[];
		}) => {
			detect: (
				source: HTMLVideoElement,
			) => Promise<Array<{ rawValue?: string }>>;
		};
		const Detector = (
			window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }
		).BarcodeDetector;
		if (!Detector || !navigator.mediaDevices?.getUserMedia) {
			setStatus(
				"Leitor pela câmera não suportado neste navegador. Digite o código EAN manualmente.",
			);
			return;
		}
		try {
			const stream = await navigator.mediaDevices.getUserMedia({
				video: { facingMode: "environment" },
			});
			streamRef.current = stream;
			setCameraOpen(true);
			requestAnimationFrame(() => {
				if (videoRef.current) {
					videoRef.current.srcObject = stream;
					void videoRef.current.play().catch(() => {});
				}
			});
			const detector = new Detector({
				formats: ["ean_13", "ean_8", "upc_a", "upc_e"],
			});
			scanTimerRef.current = window.setInterval(async () => {
				const video = videoRef.current;
				if (!video || video.readyState < 2) return;
				try {
					const found = await detector.detect(video);
					const raw = found[0]?.rawValue?.replace(/\D/g, "");
					if (raw && /^\d{8,14}$/.test(raw)) {
						stopCamera();
						setBarcode(raw);
						void lookupBarcode(raw);
					}
				} catch {}
			}, 450);
		} catch {
			stopCamera();
			setStatus(
				"Permissão de câmera negada ou indisponível neste dispositivo.",
			);
		}
	}
	const [photoFile, setPhotoFile] = useState<File | null>(null);
	const [status, setStatus] = useState("");

	const hasSpeech =
		typeof window !== "undefined" &&
		("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

	function startVoice() {
		if (!hasSpeech || listening) return;
		const win = window as unknown as {
			SpeechRecognition?: new () => SpeechRecognitionInstance;
			webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
		};
		const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
		if (!Ctor) return;
		const rec = new Ctor();
		rec.lang = "pt-BR";
		rec.interimResults = false;
		rec.maxAlternatives = 1;
		setListening(true);
		setStatus("Ouvindo descrição da refeição…");
		rec.onresult = (ev) => {
			const spoken = ev.results[0]?.[0]?.transcript ?? "";
			if (spoken) {
				setTranscript((prev) => (prev ? `${prev}, ${spoken}` : spoken));
				setStatus("Transcrição capturada. Revise e identifique os itens.");
			}
		};
		rec.onerror = () => setStatus("Não foi possível capturar áudio agora.");
		rec.onend = () => setListening(false);
		rec.start();
	}

	function analyzeTranscript() {
		if (!transcript.trim()) {
			setStatus(
				"Descreva os alimentos e quantidades (ex.: 150 g arroz branco, 2 ovos).",
			);
			return;
		}
		const parsed = parseMealTranscript(transcript, catalog);
		setCandidates(toEditable(parsed, "voice"));
		setStatus(
			parsed.length
				? `${parsed.length} item(ns) identificado(s). Confirme os alimentos e gramas abaixo.`
				: "Nenhum item identificado na descrição.",
		);
	}

	async function lookupBarcode(codeValue?: string) {
		const code = (codeValue ?? barcode).trim();
		if (!/^\d{8,14}$/.test(code)) {
			setStatus("Informe um código EAN/UPC válido (8 a 14 dígitos).");
			return;
		}
		setBarcodeBusy(true);
		setStatus("");
		setBarcodeResult(null);
		try {
			const res = await fetch("/api/nutrition/barcode", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ code }),
			});
			if (res.status === 401) {
				window.location.replace("/");
				return;
			}
			if (!res.ok) throw Error();
			const payload: BarcodeResult = await res.json();
			setBarcodeResult(payload);
			if (payload.suggestedGrams) setBarcodeGrams(payload.suggestedGrams);
			setStatus(
				payload.found
					? "Produto encontrado no Open Food Facts. Confirme antes de salvar."
					: "Código não encontrado no Open Food Facts. Cadastre manualmente em Meus alimentos.",
			);
		} catch {
			setStatus("Não foi possível consultar o código de barras agora.");
		} finally {
			setBarcodeBusy(false);
		}
	}

	async function analyzePhoto() {
		if (!photoFile) {
			setStatus("Selecione uma foto da refeição primeiro.");
			return;
		}
		if (!consentPhoto) {
			setStatus("Confirme o envio da foto (ela é descartada após análise).");
			return;
		}
		setPhotoBusy(true);
		setStatus("");
		try {
			const encoded = await readFileBase64(photoFile);
			const res = await fetch("/api/nutrition/photo", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					mimeType: encoded.mimeType,
					imageBase64: encoded.base64,
					consentPhoto: true,
				}),
			});
			if (res.status === 401) {
				window.location.replace("/");
				return;
			}
			if (!res.ok) throw Error();
			const payload = (await res.json()) as {
				mode: "ai" | "unavailable";
				reason: string;
				candidates: ParsedMealCandidate[];
			};
			if (payload.mode === "unavailable") {
				setStatus(
					`Sugestão por foto indisponível (${payload.reason}). Ative o consentimento de Nutrição em Diário e insights → AI Coach com Gemini ou Ollama.`,
				);
				return;
			}
			setCandidates(toEditable(payload.candidates, "photo"));
			setPhotoFile(null);
			setStatus(
				"Sugestões geradas e foto descartada. Confirme os alimentos do catálogo e porções.",
			);
		} catch {
			setStatus("Não foi possível analisar a foto agora.");
		} finally {
			setPhotoBusy(false);
		}
	}

	function confirmCandidates() {
		const valid = candidates.flatMap((c) => {
			if (!c.foodKey || !Number.isFinite(c.grams) || c.grams <= 0) return [];
			const [foodId, rev] = c.foodKey.split(":");
			const foodRevision = Number(rev);
			if (!foodId || !Number.isInteger(foodRevision)) return [];
			return [{ foodId, foodRevision, grams: c.grams }];
		});
		if (!valid.length) {
			setStatus(
				"Selecione ao menos um alimento do catálogo para cada item válido.",
			);
			return;
		}
		onApplyItems(tab === "photo" ? "Refeição (foto)" : "Refeição", valid);
		setCandidates([]);
		setStatus("Porções enviadas para o formulário abaixo. Revise e salve.");
	}

	if (!open) {
		return (
			<div className="intakeModes">
				{(
					[
						["voice", "Texto ou voz"],
						["barcode", "Código de barras"],
						["photo", "Foto"],
					] as const
				).map(([key, label]) => (
					<button
						type="button"
						key={key}
						onClick={() => {
							setTab(key);
							setOpen(true);
						}}
					>
						<Icon name={key} />
						{label}
					</button>
				))}
			</div>
		);
	}

	return (
		<section className="nutrition-card" aria-label="Entrada multimodal">
			<div className="actions">
				<button
					type="button"
					aria-pressed={tab === "voice"}
					onClick={() => setTab("voice")}
				>
					Voz / Texto
				</button>
				<button
					type="button"
					aria-pressed={tab === "barcode"}
					onClick={() => setTab("barcode")}
				>
					Código de barras
				</button>
				<button
					type="button"
					aria-pressed={tab === "photo"}
					onClick={() => setTab("photo")}
				>
					Foto (IA opcional)
				</button>
				<button type="button" onClick={() => setOpen(false)}>
					Fechar
				</button>
			</div>

			{status && <p role="status">{status}</p>}

			{tab === "voice" && (
				<div>
					<p>
						Descreva sua refeição (ex.:{" "}
						<em>150 g arroz branco, 120 g frango, 2 ovos</em>).
					</p>
					<textarea
						rows={2}
						maxLength={400}
						value={transcript}
						disabled={disabled}
						onChange={(e) => setTranscript(e.target.value)}
						placeholder="150 g arroz branco, 120 g frango, 1 banana"
					/>
					<div className="actions">
						{hasSpeech && (
							<button
								type="button"
								disabled={disabled || listening}
								onClick={startVoice}
							>
								{listening ? "Ouvindo…" : "Ditar (pt-BR)"}
							</button>
						)}
						<button
							type="button"
							className="primary"
							disabled={disabled}
							onClick={analyzeTranscript}
						>
							Identificar itens
						</button>
					</div>
				</div>
			)}

			{tab === "barcode" && (
				<div>
					<div className="controls">
						<label>
							Código de barras (EAN/UPC)
							<input
								type="text"
								inputMode="numeric"
								maxLength={14}
								value={barcode}
								disabled={disabled || barcodeBusy}
								onChange={(e) => setBarcode(e.target.value)}
								placeholder="Ex. 7891000100103"
							/>
						</label>
						<button
							type="button"
							className="primary"
							disabled={disabled || barcodeBusy}
							onClick={() => void lookupBarcode()}
						>
							{barcodeBusy ? "Buscando…" : "Buscar produto"}
						</button>
						<button
							type="button"
							disabled={disabled || barcodeBusy}
							onClick={() =>
								cameraOpen ? stopCamera() : void startCameraScan()
							}
						>
							{cameraOpen ? "Fechar câmera" : "Ler pela câmera"}
						</button>
					</div>
					{cameraOpen && (
						<video
							ref={videoRef}
							muted
							playsInline
							aria-label="Visualização da câmera para código de barras"
						/>
					)}
					{barcodeResult?.found && barcodeResult.food && (
						<div className="nutrition-card">
							<strong>{barcodeResult.food.name}</strong>
							<p>{barcodeResult.food.source}</p>
							<p>
								Por 100 g: {barcodeResult.food.per100.kcal ?? "—"} kcal · P{" "}
								{barcodeResult.food.per100.protein ?? "—"} g · C{" "}
								{barcodeResult.food.per100.carbs ?? "—"} g · G{" "}
								{barcodeResult.food.per100.fat ?? "—"} g
							</p>
							<div className="controls">
								<label>
									Porção inicial (g)
									<input
										type="number"
										min="1"
										max="3000"
										value={barcodeGrams}
										onChange={(e) =>
											setBarcodeGrams(Number(e.target.value) || 100)
										}
									/>
								</label>
								<button
									type="button"
									className="primary"
									disabled={disabled}
									onClick={() =>
										barcodeResult.food &&
										void onSaveBarcodeFood(barcodeResult.food, barcodeGrams)
									}
								>
									Cadastrar e preencher refeição
								</button>
							</div>
						</div>
					)}
				</div>
			)}

			{tab === "photo" && (
				<div>
					<label>
						Foto da refeição (JPEG, PNG ou WebP)
						<input
							type="file"
							accept="image/jpeg,image/png,image/webp"
							disabled={disabled || photoBusy}
							onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
						/>
					</label>
					<label>
						<input
							className="warmup"
							type="checkbox"
							checked={consentPhoto}
							disabled={disabled || photoBusy}
							onChange={(e) => setConsentPhoto(e.target.checked)}
						/>{" "}
						Autorizo envio pontual desta foto (descartada imediatamente após
						gerar sugestões)
					</label>
					<div className="actions">
						<button
							type="button"
							className="primary"
							disabled={disabled || photoBusy}
							onClick={() => void analyzePhoto()}
						>
							{photoBusy ? "Analisando…" : "Sugerir alimentos da foto"}
						</button>
					</div>
				</div>
			)}

			{candidates.length > 0 && (
				<div>
					<h3>Confirmar porções sugeridas</h3>
					{candidates.map((cand) => (
						<div className="controls" key={cand.key}>
							<label>
								Item ({cand.rawText})
								<select
									value={cand.foodKey}
									onChange={(e) =>
										setCandidates((list) =>
											list.map((row) =>
												row.key === cand.key
													? { ...row, foodKey: e.target.value }
													: row,
											),
										)
									}
								>
									<option value="">Selecione no catálogo</option>
									{catalog.map((item) => {
										const k = `${item.id}:${item.revision}`;
										return (
											<option key={k} value={k}>
												{item.name}
											</option>
										);
									})}
								</select>
							</label>
							<label>
								Porção (g) {cand.estimated ? "· estimada" : ""}
								<input
									type="number"
									min="1"
									max="3000"
									value={cand.grams}
									onChange={(e) =>
										setCandidates((list) =>
											list.map((row) =>
												row.key === cand.key
													? { ...row, grams: Number(e.target.value) || 0 }
													: row,
											),
										)
									}
								/>
							</label>
						</div>
					))}
					<button
						type="button"
						className="primary"
						disabled={disabled}
						onClick={confirmCandidates}
					>
						Confirmar e preencher refeição
					</button>
				</div>
			)}
		</section>
	);
}
