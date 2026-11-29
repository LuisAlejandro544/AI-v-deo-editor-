#!/usr/bin/env node
/**
 * Transcriptor de audio con NVIDIA Nemotron 3 Nano Omni vía OpenRouter.
 *
 * Extrae el audio de un video/audio con FFmpeg en formato MP3 mono a 16 kHz,
 * lo divide en fragmentos seguros (chunks) para no exceder límites de payload
 * ni degradar la precisión temporal, y consulta `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`
 * usando `input_audio` en base64.
 *
 * Genera un JSON compatible directamente con `cut-silences.mjs` y
 * `find-cut-candidates.mjs` (`{ words: [{ text, start, end, type: "word" }], audio_duration_secs }`),
 * y opcionalmente un archivo `.srt`.
 *
 * Código de salida especial:
 *   42 -> Cuota diaria o créditos agotados en OpenRouter (`free-models-per-day`)
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { argv, env, exit } from "node:process";
import {
  buildAudioChunks,
  buildSrtFromWords,
  classifyOpenRouterError,
  normalizeChunkWords,
  parseModelTranscriptJson,
} from "./lib/audio-transcript.mjs";

const DEFAULT_MODEL = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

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

async function transcribeChunkWithOpenRouter({ apiKey, model, mp3Path, language, chunkDuration }) {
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
    model,
    temperature: 0,
    max_tokens: 16384,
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
  };

  // Máximo 2 intentos (1 reintento corto solo ante rate limit temporal, nunca bucle infinito).
  for (let attempt = 1; attempt <= 2; attempt++) {
    const response = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "X-Title": "OpenCode Video Studio Audio Transcriber",
      },
      body: JSON.stringify(payload),
    });

    const rawBody = await response.text();
    if (!response.ok) {
      const classified = classifyOpenRouterError(response.status, rawBody);
      if (classified.kind === "daily_quota") {
        die(`OpenRouter cuota diaria agotada: ${classified.message}`, 42);
      }
      if (classified.retryable && attempt === 1) {
        console.error(`Rate limit temporal en OpenRouter; reintentando una vez en 6s...`);
        await sleep(6000);
        continue;
      }
      die(`Error de OpenRouter (${response.status}): ${classified.message}`, 1);
    }

    let data;
    try {
      data = JSON.parse(rawBody);
    } catch {
      die(`Respuesta no-JSON desde OpenRouter: ${rawBody.slice(0, 300)}`);
    }

    if (data?.error) {
      const classified = classifyOpenRouterError(429, JSON.stringify(data.error));
      if (classified.kind === "daily_quota") {
        die(`OpenRouter cuota diaria agotada: ${classified.message}`, 42);
      }
      if (classified.retryable && attempt === 1) {
        await sleep(6000);
        continue;
      }
      die(`OpenRouter devolvió error: ${classified.message}`, 1);
    }

    const content = data?.choices?.[0]?.message?.content;
    const textContent = Array.isArray(content)
      ? content.map((c) => (typeof c === "string" ? c : c?.text ?? "")).join("\n")
      : String(content ?? "");

    return parseModelTranscriptJson(textContent);
  }

  die("No se pudo obtener transcripción tras reintentar.", 1);
}

async function main() {
  const opts = parseCliArgs(argv.slice(2));
  const apiKey = env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    die("Falta la variable de entorno OPENROUTER_API_KEY para transcribir audio.", 1);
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
      extractChunkMp3(inputPath, mp3Path, chunk.start, chunk.duration);

      const parsed = await transcribeChunkWithOpenRouter({
        apiKey,
        model: opts.model,
        mp3Path,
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
