/**
 * Pruebas unitarias para la división de imágenes en lotes de máximo 4 por pasada
 * y la construcción segura del payload multimodal para NVIDIA NIM.
 */

import test from "node:test";
import assert from "node:assert/strict";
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

test("clampBatchSize fuerza el rango seguro entre 1 y 4", () => {
  assert.equal(MAX_IMAGES_PER_PASS, 4);
  assert.equal(clampBatchSize(4), 4);
  assert.equal(clampBatchSize(8), 4);
  assert.equal(clampBatchSize(99), 4);
  assert.equal(clampBatchSize(0), 1);
  assert.equal(clampBatchSize(-5), 1);
  assert.equal(clampBatchSize(NaN), 4);
});

test("chunkImages divide cualquier lista en pasadas de máximo 4 imágenes", () => {
  const nine = ["1.png", "2.png", "3.png", "4.png", "5.png", "6.png", "7.png", "8.png", "9.png"];
  const res = chunkImages(nine, 10);
  assert.equal(res.batchSize, 4);
  assert.equal(res.totalImages, 9);
  assert.equal(res.batches.length, 3);
  assert.deepEqual(res.batches[0], {
    batchIndex: 0,
    totalBatches: 3,
    images: ["1.png", "2.png", "3.png", "4.png"],
  });
  assert.deepEqual(res.batches[1], {
    batchIndex: 1,
    totalBatches: 3,
    images: ["5.png", "6.png", "7.png", "8.png"],
  });
  assert.deepEqual(res.batches[2], {
    batchIndex: 2,
    totalBatches: 3,
    images: ["9.png"],
  });
  assert.deepEqual(chunkImages([], 4), { batchSize: 4, totalImages: 0, batches: [] });
});

test("buildNvidiaVisionPayload rechaza más de 4 imágenes y formatea data URLs válidas", () => {
  assert.throws(() =>
    buildNvidiaVisionPayload({
      model: "minimaxai/minimax-m3.1-flash",
      prompt: "Analiza",
      encodedImages: [1, 2, 3, 4, 5].map((n) => ({
        name: `${n}.jpg`,
        mime: "image/jpeg",
        base64: "AAAA",
      })),
    }),
  );

  const payload = buildNvidiaVisionPayload({
    model: "minimaxai/minimax-m3.1-flash",
    prompt: "Analiza este lote",
    encodedImages: [
      { name: "a.jpg", mime: "image/jpeg", base64: "QQ==" },
      { name: "b.png", mime: "image/png", base64: "Qg==" },
    ],
    reasoningEffort: "low",
  });

  assert.equal(payload.messages[0].content.length, 3);
  assert.equal(payload.messages[0].content[1].image_url.url, "data:image/jpeg;base64,QQ==");
  assert.equal(payload.messages[0].content[2].image_url.url, "data:image/png;base64,Qg==");
  assert.equal(payload.reasoning_effort, "low");
});

test("buildBatchPrompt incluye numeración de lote y contexto previo acotado", () => {
  const prompt = buildBatchPrompt({
    userPrompt: "Revisa texto cortado",
    batchIndex: 1,
    totalBatches: 3,
    imageNames: ["frame_05.jpg", "frame_06.jpg"],
    previousFindings: ["Lote 1: Todo OK en frames 1-4"],
  });

  assert.match(prompt, /Lote 2 de 3/);
  assert.match(prompt, /1\. frame_05\.jpg/);
  assert.match(prompt, /2\. frame_06\.jpg/);
  assert.match(prompt, /Lote 1: Todo OK/);
});

test("isSupportedImageFile y getImageMimeType reconocen formatos válidos", () => {
  assert.equal(isSupportedImageFile("foto.PNG"), true);
  assert.equal(isSupportedImageFile("sheet.webp"), true);
  assert.equal(isSupportedImageFile("video.mp4"), false);
  assert.equal(getImageMimeType("a.png"), "image/png");
  assert.equal(getImageMimeType("a.jpg"), "image/jpeg");
});

test("formatBatchReport combina hallazgos de todas las pasadas", () => {
  const txt = formatBatchReport([
    { batchIndex: 0, totalBatches: 2, images: ["a.jpg", "b.jpg"], analysis: "Bien A y B" },
    { batchIndex: 1, totalBatches: 2, images: ["c.jpg"], analysis: "Bien C" },
  ]);
  assert.match(txt, /### Lote 1\/2 \(a\.jpg, b\.jpg\)\nBien A y B/);
  assert.match(txt, /### Lote 2\/2 \(c\.jpg\)\nBien C/);
});
