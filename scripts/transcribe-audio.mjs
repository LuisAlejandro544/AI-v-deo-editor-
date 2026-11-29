#!/usr/bin/env node
/**
 * Transcriptor de audio con NVIDIA Nemotron 3 Nano Omni vía NVIDIA NIM usando `curl`.
 *
 * Lógica del script:
 * 1. Extrae el audio de un video/audio con FFmpeg en formato MP3 mono a 16 kHz.
 * 2. Lo divide en fragmentos seguros (chunks) para no exceder límites de payload
 *    ni degradar la precisión temporal.
 * 3. Envía cada fragmento por `curl` (sin timeout, con `stream: true` y razonamiento medio
 *    `reasoning_budget: 8192`) a `https://integrate.api.nvidia.com/v1/chat/completions`
 *    usando `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`.
 * 4. Ensambla la respuesta SSE, valida el JSON de palabras con timestamps y genera
 *    el archivo compatible con `cut-silences.mjs` / `find-cut-candidates.mjs` y `.srt` opcional.
 *
 * Código de salida especial:
 *   42 -> Cuota agotada en NVIDIA NIM
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { argv, env, exit } from "node:process";
import {
  buildAudioChunks,
  buildSrtFromWords,
  classifyNvidiaError,
  normalizeChunkWords,
  parseModelTranscriptJson,
  parseSseChatCompletion,
} from "./lib/audio-transcript.mjs";

const DEFAULT_MODEL = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning";
const NVIDIA_NIM_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const STATUS_MARKER = "__NVIDIA_HTTP_STATUS__:";

function die(msg, code = 1) {
  console.error(msg);
  exit(code);
}

function parseCliArgs(args) {
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    console.log(
      "Uso: node scripts/transcribe-audio.mjs <video_o_audio> [--out transcript.json] [--srt out.srt]\n" +
        "     [--language auto|es|en] [--chunk-secs 150] [--model <id>]",
    );
    exit(args.length === 0 ? 1 : 0);
  }

  const opts = {
    input: null,
    out: null,
    srt: null,
    language: "auto",
    chunkSecs: 150,
    model: env.OPENCODE_AUDIO_MODEL || DEFAULT_MODEL,
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--out" || a === "-o") opts.out = args[++i];
    else if (a === "--srt") opts.srt = args[++i];
    else if (a === "--language" || a === "-l") opts.language = args[++i];
    else if (a === "--chunk-secs") opts.chunkSecs = Number(args[++i]);
    else if (a === "--model") opts.model = args[++i];
    else if (a.startsWith("--")) die(`Opción desconocida: ${a}`);
    else if (!opts.input) opts.input = a;
    else die(`Argumento inesperado: ${a}`);
  }

  if (!opts.input) die("Debes indicar la ruta del archivo de video o audio.");
  if (!Number.isFinite(opts.chunkSecs) || opts.chunkSecs < 10) {
    die("--chunk-secs debe ser un número >= 10.");
  }
  return opts;
}

function probeDuration(filePath) {
  const res = spawnSync("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    filePath,
  ]);
  if (res.status !== 0) {
    die(`ffprobe falló al inspeccionar ${filePath}: ${res.stderr?.toString() || "error desconocido"}`);
  }
  const duration = Number(res.stdout?.toString().trim());
  if (!Number.isFinite(duration) || duration <= 0) {
    die(`No se pudo determinar una duración válida para ${filePath}.`);
  }
  return duration;
}

function extractChunkMp3(inputPath, outMp3, startSec, durationSec) {
  const res = spawnSync("ffmpeg", [
    "-y",
    "-ss",
    String(startSec),
    "-t",
    String(durationSec),
    "-i",
    inputPath,
    "-vn",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-b:a",
    "48k",
    "-f",
    "mp3",
    outMp3,
  ]);
  if (res.status !== 0 || !existsSync(outMp3)) {
    die(`ffmpeg falló al extraer el chunk de audio (${startSec}s): ${res.stderr?.toString() || "error"}`);
  }
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Ejecuta `curl` contra NVIDIA NIM sin límite de tiempo (`--max-time` omitido)
 * usando streaming SSE (`Accept: text/event-stream`) y razonamiento medio.
 */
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

async function transcribeChunkWithNvidia({ apiKey, model, mp3Path, payloadPath, language, chunkDuration }) {
  const audioBase64 = readFileSync(mp3Path).toString("base64");
  const langHint =
    language && language !== "auto"
      ? `The spoken language is "${language}".`
      : "Detect the spoken language automatically (often Spanish or English).";

  const prompt = [
    `Transcribe the attached audio accurately with word-level timestamps in seconds (relative to the start of this ${chunkDuration.toFixed(2)}s audio clip).`,
    langHint,
    "Return ONLY valid JSON with this exact schema and no extra commentary:",
    '{"language_code":"es","words":[{"text":"palabra","start":0.12,"end":0.48}]}',
    "Rules:",
    "- Every spoken word (including stutters or repeated words) must appear as its own entry in `words` so mistakes can be detected.",
    "- `start` and `end` must be numbers in seconds within [0, " + chunkDuration.toFixed(2) + "].",
    "- Keep punctuation attached to the word (e.g. \"hola,\").",
  ].join("\n");

  const payload = {
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          {
            type: "input_audio",
            input_audio: {
              data: audioBase64,
              format: "mp3",
            },
          },
        ],
      },
    ],
    model,
    max_tokens: 65536,
    reasoning_budget: 8192,
    stream: true,
    temperature: 0.6,
    top_p: 0.95,
  };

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
        console.error("Rate limit temporal en NVIDIA NIM; reintentando una vez en 10s...");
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

    return parseModelTranscriptJson(content);
  }

  die("No se pudo obtener transcripción tras reintentar.", 1);
}

async function main() {
  const opts = parseCliArgs(argv.slice(2));
  const apiKey = env.NVIDIA_API_KEY?.trim();
  if (!apiKey) {
    die("Falta la variable de entorno NVIDIA_API_KEY para transcribir audio.", 1);
  }

  const inputPath = resolve(opts.input);
  if (!existsSync(inputPath)) {
    die(`Archivo no encontrado: ${inputPath}`, 1);
  }

  const stem = basename(inputPath, extname(inputPath));
  const outJsonPath = resolve(opts.out ?? join(dirname(inputPath), `${stem}.json`));
  mkdirSync(dirname(outJsonPath), { recursive: true });

  const durationSecs = probeDuration(inputPath);
  const chunks = buildAudioChunks(durationSecs, opts.chunkSecs);
  const workTmp = mkdtempSync(join(tmpdir(), "nemotron-audio-"));

  const allWords = [];
  let detectedLanguage = opts.language !== "auto" ? opts.language : undefined;

  try {
    for (const chunk of chunks) {
      const mp3Path = join(workTmp, `chunk_${chunk.index}.mp3`);
      const payloadPath = join(workTmp, `payload_${chunk.index}.json`);
      extractChunkMp3(inputPath, mp3Path, chunk.start, chunk.duration);

      const parsed = await transcribeChunkWithNvidia({
        apiKey,
        model: opts.model,
        mp3Path,
        payloadPath,
        language: detectedLanguage || opts.language,
        chunkDuration: chunk.duration,
      });

      if (!detectedLanguage && typeof parsed.language_code === "string" && parsed.language_code.trim()) {
        detectedLanguage = parsed.language_code.trim();
      }

      const normalized = normalizeChunkWords(parsed.words, chunk.start, chunk.duration);
      allWords.push(...normalized);
    }
  } finally {
    rmSync(workTmp, { recursive: true, force: true });
  }

  const transcriptDoc = {
    language_code: detectedLanguage || "auto",
    audio_duration_secs: Number(durationSecs.toFixed(3)),
    model: opts.model,
    chunks: chunks.length,
    words: allWords,
  };

  writeFileSync(outJsonPath, JSON.stringify(transcriptDoc, null, 2));

  let srtPath = null;
  if (opts.srt) {
    srtPath = resolve(opts.srt);
    mkdirSync(dirname(srtPath), { recursive: true });
    writeFileSync(srtPath, buildSrtFromWords(allWords));
  }

  console.log(
    JSON.stringify(
      {
        input: inputPath,
        output: outJsonPath,
        srt: srtPath,
        model: opts.model,
        language_code: transcriptDoc.language_code,
        duration_secs: transcriptDoc.audio_duration_secs,
        chunks: chunks.length,
        words: allWords.length,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  exit(1);
});
