import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const ROOT = join(import.meta.dirname, "..");

/**
 * Elimina comentarios `// ...` fuera de cadenas JSON para validar `opencode.jsonc`
 * sin dependencias externas.
 */
function stripJsonComments(text) {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
      continue;
    }
    out += ch;
  }
  return out;
}

test("opencode.jsonc define MiniMax como principal, Step 5 Preview como respaldo (solo texto/imagen) y excluye Nemotron", () => {
  const raw = readFileSync(join(ROOT, "opencode.jsonc"), "utf8");
  const config = JSON.parse(stripJsonComments(raw));

  assert.equal(config.model, "nvidia/minimaxai/minimax-m3.1-flash");

  const models = config.provider?.nvidia?.models ?? {};
  const modelKeys = Object.keys(models);

  assert.ok(modelKeys.includes("minimaxai/minimax-m3.1-flash"));
  assert.ok(modelKeys.includes("stepfun-ai/step-5-preview"));
  assert.equal(models["stepfun-ai/step-5-preview"].tool_call, true);
  assert.deepEqual(models["stepfun-ai/step-5-preview"].modalities?.input, ["text", "image"]);
  assert.equal(models["stepfun-ai/step-5-preview"].options?.temperature, 0.5);
  assert.equal(models["stepfun-ai/step-5-preview"].options?.top_p, 1);
  assert.equal(
    modelKeys.some((id) => /nemotron/i.test(id)),
    false,
    "Ningún modelo Nemotron debe estar configurado como agente/respaldo en opencode.jsonc",
  );
});

test("ningún agente en .opencode/agents/ usa Nemotron", () => {
  const agentsDir = join(ROOT, ".opencode/agents");
  const files = readdirSync(agentsDir).filter((name) => name.endsWith(".md"));
  assert.ok(files.length >= 6);

  for (const file of files) {
    const content = readFileSync(join(agentsDir, file), "utf8");
    const modelLine = content.split(/\r?\n/).find((line) => line.startsWith("model:"));
    assert.ok(modelLine, `${file} debe declarar model:`);
    assert.equal(
      /nemotron/i.test(modelLine),
      false,
      `${file} no debe usar Nemotron en ${modelLine}`,
    );
  }
});

test("opencode.yml usa Step 5 Preview como respaldo, reintenta 429 en bucle acotado y evita backticks sin escapar", () => {
  const workflow = readFileSync(join(ROOT, ".github/workflows/opencode.yml"), "utf8");

  assert.match(
    workflow,
    /FALLBACK_MODEL="\$\{OPENCODE_FALLBACK_MODEL:-nvidia\/stepfun-ai\/step-5-preview\}"/,
  );
  assert.equal(
    /FALLBACK_MODEL=.*nemotron/i.test(workflow),
    false,
    "FALLBACK_MODEL no debe apuntar a ningún modelo Nemotron",
  );
  assert.match(workflow, /MAX_RPM_RETRIES=3/);
  assert.match(workflow, /FB_SESSION="\$\{SESSION_ID\}_fb_\$\(date \+%s\)"/);
  assert.equal(
    workflow.includes("`node scripts/inspect-images.mjs"),
    false,
    "No debe haber backticks sin escapar dentro de strings bash con comillas dobles o heredocs",
  );
});
