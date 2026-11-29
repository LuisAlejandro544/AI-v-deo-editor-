# AI Context (Contexto Técnico para Desarrollo)

> **Nota:** Este archivo es exclusivamente para nuestro entorno de desarrollo. OpenCode tiene denegado su acceso en `.ignore` y `opencode.jsonc`.

## Decisiones Técnicas Clave

1. **OpenCode V2 (`v2.4.2`) en GitHub Actions sin action compuesta:**
   - A partir de `v2.2.0`, `anomalyco/opencode` eliminó el wrapper `anomalyco/opencode/github`.
   - Por eso `.github/workflows/opencode.yml` instala el CLI oficial (`https://opencode.ai/v2/install`, versión `2.4.2`) con caché en `~/.opencode/bin` y ejecuta `opencode run --standalone --auto --archived`.
   - La bandera `--standalone` evita intentar conectarse a un daemon persistente en CI, y `--auto` aprueba automáticamente las herramientas permitidas en `opencode.jsonc`.

2. **Modelos por defecto vía OpenRouter (`OPENROUTER_API_KEY`):**
   - `openrouter/particle-ai/particle-1:free`: Modelo principal (`video-director`, `silence-cutter`, `web-sfx-media`) y por defecto en `opencode.jsonc`; soporta 1M de contexto, texto + imágenes y *tool calling* optimizado para terminal.
   - `openrouter/nvidia/nemotron-3.5-super-vl:free`: Modelo asignado a efectos y revisión visual (`motion-zoom-editor`, `thumbnail-creator`, `final-mastering-qa`) y fallback automático en `.github/workflows/opencode.yml`; soporta texto + imágenes + video (262K contexto).

3. **Separación estricta entre entorno de desarrollo y runtime de OpenCode:**
   - `AGENTS.md` (sin prefijo) es el archivo que OpenCode descubre y carga automáticamente para ejecutar el pipeline de video.
   - Los 6 documentos de desarrollo (`README.md`, `ROADMAP.md`, `STRUCTURE.md`, `AI_CONTEXT.md`, `AGENTS_DEV.md`, `README_AI.md`) están bloqueados explícitamente en `opencode.jsonc` (`read`/`edit` -> `deny`) y listados en `.ignore` para que OpenCode nunca los lea ni los considere en sus sesiones de edición de video.

4. **Control de peso del repositorio (~4.09 MB):**
   - `ffmpeg-skill` incluye ~60 MB de demos, sitio web, docs, tests y PNGs de branding que no se usan al editar videos; `.gitignore` los excluye manteniendo únicamente `SKILL.md`, `scripts/`, `references/`, `templates/` y `LICENSE`.
   - `output/` y `video-projects/` también están ignorados en Git; el workflow entrega los resultados mediante `actions/upload-artifact@v4`.
