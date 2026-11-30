# AI Context (Contexto Técnico para Desarrollo)

> **Nota:** Este archivo es exclusivamente para nuestro entorno de desarrollo. OpenCode tiene denegado su acceso en `.ignore` y `opencode.jsonc`.

## Decisiones Técnicas Clave

1. **OpenCode V2 (`v2.4.2`) en GitHub Actions sin action compuesta:**
   - A partir de `v2.2.0`, `anomalyco/opencode` eliminó el wrapper `anomalyco/opencode/github`.
   - Por eso `.github/workflows/opencode.yml` instala el CLI oficial (`https://opencode.ai/v2/install`, versión `2.4.2`) con caché en `~/.opencode/bin` y ejecuta `opencode run --standalone --auto --archived`.
   - La bandera `--standalone` evita intentar conectarse a un daemon persistente en CI, y `--auto` aprueba automáticamente las herramientas permitidas en `opencode.jsonc`.

2. **Modelos por defecto vía NVIDIA NIM (`NVIDIA_API_KEY`, `https://integrate.api.nvidia.com/v1`):**
   - `nvidia/minimaxai/minimax-m3.1-flash`: Modelo principal de todos los agentes (`video-director`, `silence-cutter`, `motion-zoom-editor`, `web-sfx-media`, `thumbnail-creator`, `final-mastering-qa`) configurado con **razonamiento medio** (`reasoning_effort: "medium"`, `temperature: 1`, `top_p: 0.95`, `seed: 0`); soporta 1M de contexto, texto + imágenes + video y *tool calling* en terminal con alta velocidad. La herramienta `websearch` (Exa) está deshabilitada (`deny`) y se usa `webfetch` / `curl`.
   - `nvidia/stepfun-ai/step-5-preview`: Modelo de respaldo rápido para OpenCode (`OPENCODE_FALLBACK_MODEL` en `.github/workflows/opencode.yml`), con `supports_tools: true`, 1M de contexto y entrada únicamente de texto e imagen (sin audio ni video directo), usando `temperature: 0.5`, `top_p: 1`, `frequency_penalty: 0`, `presence_penalty: 0`.
   - `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`: Modelo omnimodal con entrada nativa de audio (`input_audio` MP3 mono 16 kHz por chunks), utilizado **únicamente** por el script `scripts/transcribe-audio.mjs` vía `curl` (nunca como agente ni respaldo de OpenCode para evitar fallos de seguimiento de reglas o esquemas de herramientas).
   - **Sin timeouts y recuperación doble (Caché + Artifact + `input/output/`):** Tanto `opencode.jsonc` (`timeout: false`, `headerTimeout: false`, `chunkTimeout: false`) como `.github/workflows/opencode.yml` y `curl` operan **sin límite de tiempo**. El job habilita `cache-mode: write` y `actions: write` para guardar en GitHub Actions Cache (`actions/cache@v4`), respalda también en Artifacts (`actions/upload-artifact@v4`) y copia/sube los entregables finales (`< 95 MB`) de `output/` a `input/output/` en el repositorio.

3. **Separación estricta entre entorno de desarrollo y runtime de OpenCode:**
   - `AGENTS.md` (sin prefijo) es el archivo que OpenCode descubre y carga automáticamente para ejecutar el pipeline de video.
   - Los 6 documentos de desarrollo (`README.md`, `ROADMAP.md`, `STRUCTURE.md`, `AI_CONTEXT.md`, `AGENTS_DEV.md`, `README_AI.md`) están bloqueados explícitamente en `opencode.jsonc` (`read`/`edit` -> `deny`) y listados en `.ignore` para que OpenCode nunca los lea ni los considere en sus sesiones de edición de video.

4. **Control de peso del repositorio (~4.09 MB):**
   - `ffmpeg-skill` incluye ~60 MB de demos, sitio web, docs, tests y PNGs de branding que no se usan al editar videos; `.gitignore` los excluye manteniendo únicamente `SKILL.md`, `scripts/`, `references/`, `templates/` y `LICENSE`.
   - `output/` y `video-projects/` también están ignorados en Git; el workflow entrega los resultados mediante `actions/upload-artifact@v4`.
