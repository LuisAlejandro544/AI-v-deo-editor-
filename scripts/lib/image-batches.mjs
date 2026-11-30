/**
 * Utilidades puras para inspección visual por lotes de máximo 4 imágenes por pasada.
 *
 * Evita exceder el límite de 8 imágenes por petición en NVIDIA NIM
 * (`minimaxai/minimax-m3.1-flash`) dividiendo cualquier cantidad de imágenes
 * en pasadas secuenciales de hasta 4 imágenes cada una.
 */

import { extname } from "node:path";

export const MAX_IMAGES_PER_PASS = 4;

export const SUPPORTED_IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);

/**
 * Indica si la ruta tiene una extensión de imagen soportada.
 *
 * @param {string} filePath
 * @returns {boolean}
 */
export function isSupportedImageFile(filePath) {
  if (typeof filePath !== "string" || !filePath.trim()) return false;
  return SUPPORTED_IMAGE_EXTENSIONS.has(extname(filePath.trim()).toLowerCase());
}

/**
 * Obtiene el MIME type correspondiente a la extensión de imagen.
 *
 * @param {string} filePath
 * @returns {string}
 */
export function getImageMimeType(filePath) {
  const ext = extname(String(filePath || "")).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return "image/jpeg";
}

/**
 * Acota el tamaño de lote permitido entre 1 y MAX_IMAGES_PER_PASS (4).
 *
 * @param {number} [requestedSize=4]
 * @returns {number}
 */
export function clampBatchSize(requestedSize = MAX_IMAGES_PER_PASS) {
  const n = Number(requestedSize);
  if (!Number.isFinite(n)) return MAX_IMAGES_PER_PASS;
  return Math.max(1, Math.min(MAX_IMAGES_PER_PASS, Math.floor(n)));
}

/**
 * Divide una lista de rutas de imágenes en lotes secuenciales de máximo 4 imágenes.
 *
 * @param {string[]} imagePaths
 * @param {number} [batchSize=4]
 * @returns {{ batchSize: number, totalImages: number, batches: Array<{ batchIndex: number, totalBatches: number, images: string[] }> }}
 */
export function chunkImages(imagePaths, batchSize = MAX_IMAGES_PER_PASS) {
  const safeSize = clampBatchSize(batchSize);
  const valid = Array.isArray(imagePaths)
    ? imagePaths.filter((p) => typeof p === "string" && p.trim().length > 0)
    : [];

  if (valid.length === 0) {
    return { batchSize: safeSize, totalImages: 0, batches: [] };
  }

  const rawChunks = [];
  for (let i = 0; i < valid.length; i += safeSize) {
    rawChunks.push(valid.slice(i, i + safeSize));
  }

  const totalBatches = rawChunks.length;
  const batches = rawChunks.map((images, batchIndex) => ({
    batchIndex,
    totalBatches,
    images,
  }));

  return {
    batchSize: safeSize,
    totalImages: valid.length,
    batches,
  };
}

/**
 * Construye el prompt para una pasada específica de hasta 4 imágenes,
 * manteniendo continuidad textual con pasadas anteriores sin reenviar imágenes previas.
 *
 * @param {{ userPrompt: string, batchIndex: number, totalBatches: number, imageNames: string[], previousFindings?: string[] }} params
 * @returns {string}
 */
export function buildBatchPrompt({
  userPrompt,
  batchIndex,
  totalBatches,
  imageNames,
  previousFindings = [],
}) {
  const numbered = imageNames.map((name, idx) => `${idx + 1}. ${name}`).join("\n");
  const lines = [
    `Inspección visual por lotes — Lote ${batchIndex + 1} de ${totalBatches} (${imageNames.length} imagen(es) en esta pasada).`,
    "",
    "Imágenes adjuntas en orden:",
    numbered,
    "",
    "Instrucción:",
    userPrompt,
  ];

  if (Array.isArray(previousFindings) && previousFindings.length > 0) {
    const compactPrev = previousFindings
      .slice(-3)
      .map((txt, idx) => {
        const clean = String(txt || "").trim();
        return clean.length > 900 ? `${clean.slice(0, 900)}...` : clean;
      })
      .join("\n---\n");
    lines.push("", "Contexto resumido de pasadas anteriores (solo texto):", compactPrev);
  }

  lines.push(
    "",
    "Responde de forma clara y concisa indicando hallazgos por nombre/número de imagen en este lote.",
  );
  return lines.join("\n");
}

/**
 * Construye el payload JSON para NVIDIA NIM validando estrictamente que no supere 4 imágenes.
 *
 * @param {{ model: string, prompt: string, encodedImages: Array<{ name: string, mime: string, base64: string }>, reasoningEffort?: string }} params
 * @returns {Record<string, unknown>}
 */
export function buildNvidiaVisionPayload({
  model,
  prompt,
  encodedImages,
  reasoningEffort = "low",
}) {
  if (!Array.isArray(encodedImages) || encodedImages.length === 0) {
    throw new Error("Debes proporcionar al menos 1 imagen para analizar.");
  }
  if (encodedImages.length > MAX_IMAGES_PER_PASS) {
    throw new Error(
      `Se intentaron enviar ${encodedImages.length} imágenes en una sola pasada; el máximo permitido es ${MAX_IMAGES_PER_PASS}.`,
    );
  }

  const content = [{ type: "text", text: prompt }];
  for (const img of encodedImages) {
    content.push({
      type: "image_url",
      image_url: {
        url: `data:${img.mime};base64,${img.base64}`,
      },
    });
  }

  const payload = {
    model,
    messages: [{ role: "user", content }],
    max_tokens: 4096,
    stream: true,
    temperature: 0.4,
    top_p: 0.95,
  };

  if (reasoningEffort && reasoningEffort !== "off") {
    payload.reasoning_effort = reasoningEffort;
  }

  return payload;
}

/**
 * Formatea el reporte legible de todas las pasadas completadas.
 *
 * @param {Array<{ batchIndex: number, totalBatches: number, images: string[], analysis: string }>} batchResults
 * @returns {string}
 */
export function formatBatchReport(batchResults) {
  if (!Array.isArray(batchResults) || batchResults.length === 0) {
    return "No se analizaron imágenes.";
  }

  return batchResults
    .map(
      (b) =>
        `### Lote ${b.batchIndex + 1}/${b.totalBatches} (${b.images.join(", ")})\n${b.analysis.trim()}`,
    )
    .join("\n\n");
}
