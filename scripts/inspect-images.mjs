#!/usr/bin/env node
/**
 * Inspector visual por lotes de máximo 4 imágenes por pasada vía NVIDIA NIM.
 *
 * Lógica del script:
 * 1. Recibe rutas de imágenes o directorios y filtra formatos soportados (.jpg, .png, .webp, .gif).
 * 2. Divide las imágenes en pasadas secuenciales de hasta 4 imágenes como máximo
 *    (`MAX_IMAGES_PER_PASS = 4`), evitando superar el límite de 8 imágenes por petición
 *    en `nvidia/minimaxai/minimax-m3.1-flash` y evitando acumular imágenes en la sesión de OpenCode.
 * 3. Redimensiona/comprime temporalmente imágenes grandes a JPEG compacto (<= 1280px) con FFmpeg
 *    cuando está disponible para acelerar la subida y evitar rechazos de seguridad/payload.
 * 4. Envía cada lote en una petición independiente sin estado mediante `curl` a NVIDIA NIM
 *    pasando solo un resumen textual de lotes anteriores cuando hay más de 4 imágenes.
 *
 * Código de salida especial:
 *   42 -> Cuota agotada en NVIDIA NIM
 */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { argv, env, exit } from "node:process";
import { classifyNvidiaError, parseSseChatCompletion } from "./lib/audio-transcript.mjs";
import {
  buildBatchPrompt,
  buildNvidiaVisionPayload,
  chunkImages,
  clampBatchSize,
  formatBatchReport,
  getImageMimeType,
  isSupportedImageFile,
  MAX_IMAGES_PER_PASS,
} from "./lib/image-batches.mjs";

const DEFAULT_MODEL = "nvidia/minimaxai/minimax-m3.1-flash";
const NVIDIA_NIM_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const STATUS_MARKER = "__NVIDIA_HTTP_STATUS__:";

function die(msg, code = 1) {
  console.error(msg);
  exit(code);
}

function stripProviderPrefix(modelId) {
  return String(modelId || "").replace(/^nvidia\//, "");
}

function parseCliArgs(args) {
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    console.log(
      "Uso: node scripts/inspect-images.mjs <img_o_dir...> [--prompt \"...\"] [--batch-size 4]\n" +
        "     [--max-width 1280] [--reasoning low|medium|off] [--out report.json] [--model <id>]",
    );
    exit(args.length === 0 ? 1 : 0);
  }

  const opts = {
    inputs: [],
    prompt:
      "Describe brevemente qué aparece en cada imagen, verifica si hay texto cortado, solapamientos o defectos visuales y destaca los detalles útiles para edición de video o miniatura.",
    batchSize: MAX_IMAGES_PER_PASS,
    maxWidth: 1280,
    reasoning: "low",
    out: null,
    model: stripProviderPrefix(env.OPENCODE_MODEL || DEFAULT_MODEL),
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--prompt" || a === "-p") opts.prompt = args[++i];
    else if (a === "--batch-size" || a === "-b") opts.batchSize = clampBatchSize(Number(args[++i]));
    else if (a === "--max-width") opts.maxWidth = Number(args[++i]);
    else if (a === "--reasoning") opts.reasoning = String(args[++i] || "low");
    else if (a === "--out" || a === "-o") opts.out = args[++i];
    else if (a === "--model" || a === "-m") opts.model = stripProviderPrefix(args[++i]);
    else if (a.startsWith("--")) die(`Opción desconocida: ${a}`);
    else opts.inputs.push(a);
  }

  if (opts.inputs.length === 0) {
    die("Debes indicar al menos una imagen o carpeta.");
  }
  if (!Number.isFinite(opts.maxWidth) || opts.maxWidth < 0) {
    die("--max-width debe ser >= 0.");
  }
  return opts;
}

function collectImages(inputs) {
  const found = [];
  const seen = new Set();

  for (const raw of inputs) {
    const full = resolve(raw);
    if (!existsSync(full)) {
      die(`Ruta no encontrada: ${raw}`);
    }
    const st = statSync(full);
    if (st.isDirectory()) {
      const entries = readdirSync(full).sort((a, b) => a.localeCompare(b));
      for (const entry of entries) {
        const candidate = join(full, entry);
        if (statSync(candidate).isFile() && isSupportedImageFile(candidate) && !seen.has(candidate)) {
          seen.add(candidate);
          found.push(candidate);
        }
      }
    } else if (st.isFile()) {
      if (!isSupportedImageFile(full)) {
        die(`Formato de imagen no soportado: ${raw}`);
      }
      if (!seen.has(full)) {
        seen.add(full);
        found.push(full);
      }
    }
  }

  return found;
}

function prepareCompactImage(srcPath, tmpDir, index, maxWidth) {
  if (maxWidth > 0) {
    const outJpg = join(tmpDir, `img_${String(index).padStart(3, "0")}.jpg`);
    const res = spawnSync("ffmpeg", [
      "-y",
      "-v",
      "error",
      "-i",
      srcPath,
      "-vf",
      `scale='min(${Math.floor(maxWidth)},iw)':-2`,
      "-q:v",
      "4",
      "-frames:v",
      "1",
      outJpg,
    ]);
    if (res.status === 0 && existsSync(outJpg)) {
      return {
        name: basename(srcPath),
        mime: "image/jpeg",
        base64: readFileSync(outJpg).toString("base64"),
      };
    }
  }

  return {
    name: basename(srcPath),
    mime: getImageMimeType(srcPath),
    base64: readFileSync(srcPath).toString("base64"),
  };
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function invokeNvidiaNimWithCurl({ apiKey, payloadPath }) {
  const res = spawnSync(
    "curl",
    [
      "-sS",
      "-N",
      "-w",
      `\n${STATUS_MARKER}%{http_code}`,
      NVIDIA_NIM_URL,
      "-H",
      `Authorization: Bearer ${apiKey}`,
      "-H",
      "Content-Type: application/json",
      "-H",
      "Accept: text/event-stream",
      "-d",
      `@${payloadPath}`,
    ],
    {
      encoding: "utf8",
      maxBuffer: 50 * 1024 * 1024,
    },
  );

  if (res.error) {
    throw new Error(`No se pudo ejecutar curl: ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(`curl falló (código ${res.status}): ${res.stderr?.trim() || "error de red"}`);
  }

  const rawOutput = res.stdout || "";
  const markerIndex = rawOutput.lastIndexOf(`\n${STATUS_MARKER}`);
  if (markerIndex === -1) {
    return { status: 0, body: rawOutput };
  }

  const body = rawOutput.slice(0, markerIndex);
  const statusStr = rawOutput.slice(markerIndex + 1 + STATUS_MARKER.length).trim();
  return { status: Number(statusStr) || 0, body };
}

async function analyzeBatchWithNvidia({
  apiKey,
  model,
  prompt,
  encodedImages,
  payloadPath,
  reasoningEffort,
}) {
  const payload = buildNvidiaVisionPayload({
    model,
    prompt,
    encodedImages,
    reasoningEffort,
  });

  writeFileSync(payloadPath, JSON.stringify(payload));

  // Máximo 2 intentos (1 reintento breve ante rate limit temporal, nunca bucle infinito).
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { status, body } = invokeNvidiaNimWithCurl({ apiKey, payloadPath });

    if (status < 200 || status >= 300) {
      const classified = classifyNvidiaError(status, body);
      if (classified.kind === "quota") {
        die(`NVIDIA NIM cuota agotada: ${classified.message}`, 42);
      }
      if (classified.retryable && attempt === 1) {
        console.error("Rate limit temporal en NVIDIA NIM; reintentando lote una vez en 10s...");
        await sleep(10000);
        continue;
      }
      die(`Error de NVIDIA NIM (${status}): ${classified.message}`, 1);
    }

    const { content, error } = parseSseChatCompletion(body);
    if (error) {
      const classified = classifyNvidiaError(429, JSON.stringify(error));
      if (classified.kind === "quota") {
        die(`NVIDIA NIM cuota agotada: ${classified.message}`, 42);
      }
      if (classified.retryable && attempt === 1) {
        await sleep(10000);
        continue;
      }
      die(`NVIDIA NIM devolvió error: ${classified.message}`, 1);
    }

    return content.trim();
  }

  die("No se pudo analizar el lote tras reintentar.", 1);
}

async function main() {
  const opts = parseCliArgs(argv.slice(2));
  const apiKey = env.NVIDIA_API_KEY?.trim();
  if (!apiKey) {
    die("Falta la variable de entorno NVIDIA_API_KEY para inspeccionar imágenes.", 1);
  }

  const imageFiles = collectImages(opts.inputs);
  if (imageFiles.length === 0) {
    die("No se encontraron imágenes válidas en las rutas indicadas.", 1);
  }

  const plan = chunkImages(imageFiles, opts.batchSize);
  const workTmp = mkdtempSync(join(tmpdir(), "nim-vision-batch-"));
  const batchResults = [];
  const previousFindings = [];

  try {
    let imgCounter = 0;
    for (const batch of plan.batches) {
      const encodedImages = batch.images.map((srcPath) => {
        imgCounter += 1;
        return prepareCompactImage(srcPath, workTmp, imgCounter, opts.maxWidth);
      });

      const batchPrompt = buildBatchPrompt({
        userPrompt: opts.prompt,
        batchIndex: batch.batchIndex,
        totalBatches: batch.totalBatches,
        imageNames: encodedImages.map((img) => img.name),
        previousFindings,
      });

      const payloadPath = join(workTmp, `payload_batch_${batch.batchIndex}.json`);
      const analysis = await analyzeBatchWithNvidia({
        apiKey,
        model: opts.model,
        prompt: batchPrompt,
        encodedImages,
        payloadPath,
        reasoningEffort: opts.reasoning,
      });

      previousFindings.push(`Lote ${batch.batchIndex + 1}: ${analysis}`);
      batchResults.push({
        batchIndex: batch.batchIndex,
        totalBatches: batch.totalBatches,
        images: encodedImages.map((img) => img.name),
        analysis,
      });
    }
  } finally {
    rmSync(workTmp, { recursive: true, force: true });
  }

  const reportText = formatBatchReport(batchResults);
  const doc = {
    model: opts.model,
    batchSize: plan.batchSize,
    totalImages: plan.totalImages,
    totalBatches: plan.batches.length,
    batches: batchResults,
    summary: reportText,
  };

  if (opts.out) {
    const outPath = resolve(opts.out);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(doc, null, 2));
  }

  console.log(reportText);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  exit(1);
});
