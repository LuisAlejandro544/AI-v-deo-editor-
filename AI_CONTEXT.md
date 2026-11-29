# AI Context (Contexto Técnico para Desarrollo)

> **Nota:** Este archivo es exclusivamente para nuestro entorno de desarrollo. OpenCode tiene denegado su acceso en `.ignore` y `opencode.jsonc`.

## Decisiones Técnicas Clave

1. **OpenCode V2 (`v2.4.2`) en GitHub Actions sin action compuesta:**
   - A partir de `v2.2.0`, `anomalyco/opencode` eliminó el wrapper `anomalyco/opencode/github`.
   - Por eso `.github/workflows/opencode.yml` instala el CLI oficial (`https://opencode.ai/v2/install`, versión `2.4.2`) con caché en `~/.opencode/bin` y ejecuta `opencode run --standalone --auto --archived`.
   - La bandera `--standalone` evita intentar conectarse a un daemon persistente en CI, y `--auto` aprueba automáticamente las herramientas permitidas en `opencode.jsonc`.

2. **Modelos por defecto vía OpenRouter (`OPENROUTER_API_KEY`):**
   - `openrouter/particle-ai/particle-1:free`: Modelo principal (`video-director`, `silence-cutter`) y por defecto en `opencode.jsonc`; soporta 1M de contexto, texto + imágenes y *tool calling* optimizado para terminal.
   - `openrouter/nvidia/nemotron-3.5-super-vl:free`: Modelo asignado a efectos visuales y miniaturas (`motion-zoom-editor`, `thumbnail-creator`) y fallback por defecto en `.github/workflows/opencode.yml`; soporta texto + imágenes + video (262K contexto).
   - `openrouter/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`: Modelo omnimodal con entrada nativa de audio (`text`, `image`, `video`, `audio`, 262K contexto), asignado a `web-sfx-media`, `final-mastering-qa` y al script `scripts/transcribe-audio.mjs` (con `input_audio` en MP3 mono 16 kHz por chunks).
   - **Watchdog anti-bucle y recuperación por Artifact en CI:** `.github/workflows/opencode.yml` supervisa en tiempo real la salida de `opencode run`; si detecta `free-models-per-day` (límite diario de OpenRouter) o `retrying (attempt >= 3)`, detiene OpenCode de inmediato. Como GitHub bloquea la escritura en `actions/cache` para eventos `issue_comment`/`issues`, el estado (`video-projects/`, `output/` y la sesión de OpenCode) se guarda y restaura mediante Artifacts (`actions/upload-artifact@v4` / `actions/download-artifact@v4` con `actions: read`).

3. **Separación estricta entre entorno de desarrollo y runtime de OpenCode:**
   - `AGENTS.md` (sin prefijo) es el archivo que OpenCode descubre y carga automáticamente para ejecutar el pipeline de video.
   - Los 6 documentos de desarrollo (`README.md`, `ROADMAP.md`, `STRUCTURE.md`, `AI_CONTEXT.md`, `AGENTS_DEV.md`, `README_AI.md`) están bloqueados explícitamente en `opencode.jsonc` (`read`/`edit` -> `deny`) y listados en `.ignore` para que OpenCode nunca los lea ni los considere en sus sesiones de edición de video.

4. **Control de peso del repositorio (~4.09 MB):**
   - `ffmpeg-skill` incluye ~60 MB de demos, sitio web, docs, tests y PNGs de branding que no se usan al editar videos; `.gitignore` los excluye manteniendo únicamente `SKILL.md`, `scripts/`, `references/`, `templates/` y `LICENSE`.
   - `output/` y `video-projects/` también están ignorados en Git; el workflow entrega los resultados mediante `actions/upload-artifact@v4`.
