/**
 * Utilidades puras para segmentación, parseo de streams SSE, normalización de transcripciones
 * de audio y clasificación de errores de NVIDIA NIM (`integrate.api.nvidia.com`).
 *
 * Se mantienen separadas de la lógica de `curl`/FFmpeg para poder probarlas
 * de forma determinista con `node --test`.
 */

/**
 * Divide una duración total de audio en ventanas temporales (chunks) de tamaño acotado.
 * Si el resto final es muy corto (< 5 s) y ya existe al menos un chunk previo, se fusiona
 * con el último para evitar fragmentos casi vacíos.
 *
 * @param {number} totalDurationSecs Duración total del audio en segundos.
 * @param {number} [chunkSecs=150] Duración máxima por fragmento en segundos.
 * @returns {Array<{ index: number, start: number, duration: number }>}
 */
export function buildAudioChunks(totalDurationSecs, chunkSecs = 150) {
  if (!Number.isFinite(totalDurationSecs) || totalDurationSecs <= 0) {
    return [];
  }
  const safeChunk = Number.isFinite(chunkSecs) && chunkSecs >= 10 ? chunkSecs : 150;
  if (totalDurationSecs <= safeChunk) {
    return [{ index: 0, start: 0, duration: Number(totalDurationSecs.toFixed(3)) }];
  }

  const chunks = [];
  let cursor = 0;
  let index = 0;
  while (cursor < totalDurationSecs) {
    const remaining = totalDurationSecs - cursor;
    if (remaining <= safeChunk) {
      chunks.push({ index, start: Number(cursor.toFixed(3)), duration: Number(remaining.toFixed(3)) });
      break;
    }
    const nextRemaining = remaining - safeChunk;
    if (nextRemaining > 0 && nextRemaining < 5) {
      chunks.push({ index, start: Number(cursor.toFixed(3)), duration: Number(remaining.toFixed(3)) });
      break;
    }
    chunks.push({ index, start: Number(cursor.toFixed(3)), duration: safeChunk });
    cursor += safeChunk;
    index += 1;
  }
  return chunks;
}

/**
 * Extrae el texto final del asistente desde una respuesta SSE (`text/event-stream`)
 * o JSON estándar devuelta por `curl` contra NVIDIA NIM.
 * Ignora bloques `reasoning_content` y concatena únicamente `delta.content` / `message.content`.
 *
 * @param {string} rawResponse Respuesta cruda obtenida de `curl`.
 * @returns {{ content: string, error: unknown | null }}
 */
export function parseSseChatCompletion(rawResponse) {
  if (typeof rawResponse !== "string" || !rawResponse.trim()) {
    throw new Error("NVIDIA NIM devolvió una respuesta vacía.");
  }

  const trimmed = rawResponse.trim();

  // Si la respuesta llegó como JSON completo (sin SSE `data:`), la procesamos directamente.
  if (trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed);
    if (parsed?.error) {
      return { content: "", error: parsed.error };
    }
    const content = parsed?.choices?.[0]?.message?.content;
    const textContent = Array.isArray(content)
      ? content.map((c) => (typeof c === "string" ? c : c?.text ?? "")).join("\n")
      : String(content ?? "");
    return { content: textContent, error: null };
  }

  const parts = [];
  let streamError = null;

  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;

    let chunk;
    try {
      chunk = JSON.parse(payload);
    } catch {
      continue;
    }

    if (chunk?.error) {
      streamError = chunk.error;
      break;
    }

    const deltaContent = chunk?.choices?.[0]?.delta?.content;
    if (typeof deltaContent === "string") {
      parts.push(deltaContent);
    } else if (Array.isArray(deltaContent)) {
      for (const item of deltaContent) {
        parts.push(typeof item === "string" ? item : item?.text ?? "");
      }
    } else {
      const msgContent = chunk?.choices?.[0]?.message?.content;
      if (typeof msgContent === "string") {
        parts.push(msgContent);
      }
    }
  }

  return { content: parts.join(""), error: streamError };
}

/**
 * Extrae el objeto JSON desde una respuesta textual del modelo, tolerando bloques
 * Markdown (```json ... ```) o texto previo de razonamiento.
 *
 * @param {string} rawText Respuesta cruda devuelta por el modelo.
 * @returns {{ language_code?: string, words?: Array<unknown> }}
 */
export function parseModelTranscriptJson(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) {
    throw new Error("El modelo devolvió una respuesta vacía.");
  }

  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;

  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === "object") return parsed;
  } catch {
    // Intenta localizar el primer objeto JSON balanceado dentro del texto.
  }

  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const slice = candidate.slice(firstBrace, lastBrace + 1);
    const parsed = JSON.parse(slice);
    if (parsed && typeof parsed === "object") return parsed;
  }

  throw new Error("No se encontró un objeto JSON válido en la respuesta del modelo.");
}

/**
 * Normaliza palabras con timestamps relativos de un fragmento y los traslada
 * al timeline global del audio original sumando `chunkStartSec`.
 *
 * @param {Array<{ text?: string, word?: string, start?: number, end?: number }>} rawWords
 * @param {number} chunkStartSec Offset inicial del chunk en segundos.
 * @param {number} chunkDurationSec Duración del chunk en segundos.
 * @returns {Array<{ text: string, start: number, end: number, type: "word" }>}
 */
export function normalizeChunkWords(rawWords, chunkStartSec, chunkDurationSec) {
  if (!Array.isArray(rawWords)) return [];
  const offset = Number.isFinite(chunkStartSec) && chunkStartSec >= 0 ? chunkStartSec : 0;
  const maxLocal = Number.isFinite(chunkDurationSec) && chunkDurationSec > 0 ? chunkDurationSec : Infinity;

  const out = [];
  for (const item of rawWords) {
    if (!item || typeof item !== "object") continue;
    const text = String(item.text ?? item.word ?? "").trim();
    const rawStart = Number(item.start);
    const rawEnd = Number(item.end ?? item.start);
    if (!text || !Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) continue;

    const localStart = Math.max(0, Math.min(rawStart, maxLocal));
    const localEnd = Math.max(localStart, Math.min(rawEnd, maxLocal));
    const globalStart = Number((offset + localStart).toFixed(3));
    const globalEnd = Number(Math.max(globalStart + 0.02, offset + localEnd).toFixed(3));

    out.push({
      text,
      start: globalStart,
      end: globalEnd,
      type: "word",
    });
  }

  out.sort((a, b) => a.start - b.start || a.end - b.end);
  return out;
}

/**
 * Clasifica respuestas HTTP de error de NVIDIA NIM para distinguir límites temporales
 * de RPM (429 / 5xx) frente a cuotas agotadas o errores de credenciales.
 *
 * @param {number} status Código HTTP de respuesta.
 * @param {string} bodyText Cuerpo de error en texto o JSON serializado.
 * @returns {{ kind: "quota" | "rate_limit" | "error", retryable: boolean, message: string }}
 */
export function classifyNvidiaError(status, bodyText) {
  const msg = String(bodyText || "").trim();
  const isQuotaOrBilling =
    /insufficient_quota|daily limit|monthly limit|payment required|credits exhausted|account suspended/i.test(msg) ||
    status === 402;

  if (isQuotaOrBilling) {
    return {
      kind: "quota",
      retryable: false,
      message: msg || `Cuota agotada en NVIDIA NIM (HTTP ${status})`,
    };
  }

  if (status === 429 || status === 502 || status === 503 || status === 504) {
    return {
      kind: "rate_limit",
      retryable: true,
      message: msg || `Límite temporal o indisponibilidad en NVIDIA NIM (HTTP ${status})`,
    };
  }

  return {
    kind: "error",
    retryable: false,
    message: msg || `Error HTTP ${status} en NVIDIA NIM`,
  };
}

/**
 * Formatea segundos al estándar de tiempo SRT (`HH:MM:SS,mmm`).
 *
 * @param {number} seconds
 * @returns {string}
 */
export function fmtSrtTimestamp(seconds) {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSecs = Math.floor(totalMs / 1000);
  const s = totalSecs % 60;
  const totalMins = Math.floor(totalSecs / 60);
  const m = totalMins % 60;
  const h = Math.floor(totalMins / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

/**
 * Agrupa palabras cronológicas en bloques legibles de subtítulos SRT.
 *
 * @param {Array<{ text: string, start: number, end: number }>} words
 * @param {{ maxWords?: number, maxGapSecs?: number, maxDurationSecs?: number }} [opts]
 * @returns {string}
 */
export function buildSrtFromWords(words, opts = {}) {
  if (!Array.isArray(words) || words.length === 0) return "";
  const maxWords = opts.maxWords ?? 7;
  const maxGapSecs = opts.maxGapSecs ?? 0.65;
  const maxDurationSecs = opts.maxDurationSecs ?? 3.5;

  const blocks = [];
  let bucket = [];

  const flush = () => {
    if (bucket.length === 0) return;
    const start = bucket[0].start;
    const end = Math.max(start + 0.1, bucket[bucket.length - 1].end);
    const text = bucket.map((w) => w.text).join(" ").replace(/\s+([,.!?;:])/g, "$1");
    blocks.push({ start, end, text });
    bucket = [];
  };

  for (const word of words) {
    if (bucket.length > 0) {
      const prev = bucket[bucket.length - 1];
      const gap = word.start - prev.end;
      const span = word.end - bucket[0].start;
      if (bucket.length >= maxWords || gap >= maxGapSecs || span > maxDurationSecs) {
        flush();
      }
    }
    bucket.push(word);
    if (/[.!?]$/.test(word.text)) {
      flush();
    }
  }
  flush();

  return blocks
    .map((b, idx) => `${idx + 1}\n${fmtSrtTimestamp(b.start)} --> ${fmtSrtTimestamp(b.end)}\n${b.text}`)
    .join("\n\n") + "\n";
}
