/**
 * Pruebas unitarias para la lógica pura de transcripción de audio, parseo SSE de curl
 * y clasificación de errores de NVIDIA NIM.
 */

import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAudioChunks,
  buildSrtFromWords,
  classifyNvidiaError,
  fmtSrtTimestamp,
  normalizeChunkWords,
  parseModelTranscriptJson,
  parseSseChatCompletion,
} from "./lib/audio-transcript.mjs";

test("buildAudioChunks divide duraciones largas y fusiona colas muy cortas", () => {
  assert.deepEqual(buildAudioChunks(60, 150), [{ index: 0, start: 0, duration: 60 }]);
  assert.deepEqual(buildAudioChunks(153, 150), [{ index: 0, start: 0, duration: 153 }]);
  assert.deepEqual(buildAudioChunks(310, 150), [
    { index: 0, start: 0, duration: 150 },
    { index: 1, start: 150, duration: 150 },
    { index: 2, start: 300, duration: 10 },
  ]);
  assert.deepEqual(buildAudioChunks(0, 150), []);
});

test("parseSseChatCompletion ensambla chunks SSE de curl ignorando reasoning_content", () => {
  const sse = [
    'data: {"choices":[{"delta":{"reasoning_content":"Analizando audio..."}}]}',
    'data: {"choices":[{"delta":{"content":"{\\"language_code\\":\\"es\\","}}]}',
    'data: {"choices":[{"delta":{"content":"\\"words\\":[{\\"text\\":\\"Hola\\",\\"start\\":0.1,\\"end\\":0.4}]}"}}]}',
    "data: [DONE]",
  ].join("\n\n");

  const { content, error } = parseSseChatCompletion(sse);
  assert.equal(error, null);
  const parsed = parseModelTranscriptJson(content);
  assert.equal(parsed.language_code, "es");
  assert.equal(parsed.words.length, 1);
  assert.equal(parsed.words[0].text, "Hola");
});

test("parseModelTranscriptJson soporta bloques markdown y texto previo", () => {
  const fenced = 'Aquí está la transcripción:\n```json\n{"language_code":"es","words":[{"text":"Hola","start":0.1,"end":0.4}]}\n```';
  const parsed = parseModelTranscriptJson(fenced);
  assert.equal(parsed.language_code, "es");
  assert.equal(parsed.words.length, 1);
  assert.equal(parsed.words[0].text, "Hola");
});

test("normalizeChunkWords traslada offsets y acota tiempos inválidos", () => {
  const words = normalizeChunkWords(
    [
      { text: " uno ", start: -1, end: 0.5 },
      { word: "dos", start: 2.0, end: 2.0 },
      { text: "fuera", start: 999, end: 1000 },
      { text: "", start: 1, end: 2 },
    ],
    150,
    10,
  );
  assert.equal(words.length, 3);
  assert.deepEqual(words[0], { text: "uno", start: 150, end: 150.5, type: "word" });
  assert.deepEqual(words[1], { text: "dos", start: 152, end: 152.02, type: "word" });
  assert.deepEqual(words[2], { text: "fuera", start: 160, end: 160.02, type: "word" });
});

test("classifyNvidiaError distingue cuota agotada de rate limit temporal", () => {
  const quota = classifyNvidiaError(402, "insufficient_quota: credits exhausted");
  assert.equal(quota.kind, "quota");
  assert.equal(quota.retryable, false);

  const temp = classifyNvidiaError(429, "Too many requests per minute, please try again");
  assert.equal(temp.kind, "rate_limit");
  assert.equal(temp.retryable, true);
});

test("buildSrtFromWords y fmtSrtTimestamp generan SRT válido", () => {
  assert.equal(fmtSrtTimestamp(65.25), "00:01:05,250");
  const srt = buildSrtFromWords([
    { text: "Hola", start: 0.1, end: 0.4 },
    { text: "mundo.", start: 0.45, end: 0.9 },
    { text: "Prueba", start: 2.0, end: 2.4 },
  ]);
  assert.match(srt, /^1\n00:00:00,100 --> 00:00:00,900\nHola mundo\.\n\n2\n00:00:02,000 --> 00:00:02,400\nPrueba\n$/);
});
