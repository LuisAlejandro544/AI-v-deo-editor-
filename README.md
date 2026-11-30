# Studio de Edición de Video con OpenCode V2

> **Nota:** Este archivo es documentación exclusiva para nuestro entorno de desarrollo. OpenCode tiene bloqueado su acceso mediante `.ignore` y `opencode.jsonc`.

Repositorio configurado para editar videos de forma automatizada desde GitHub Issues usando **OpenCode V2 (`v2.4.2`)**, un agente director y 5 subagentes especialistas apoyados por 19 *skills* de edición (FFmpeg, Remotion, corte de silencios, motion graphics, diseño sonoro y miniaturas).

## Cómo funciona el flujo
1. Sube tu video crudo (y opcionalmente imágenes, logos u objetos para miniaturas) a la carpeta `input/`.
2. Abre un Issue en GitHub (o comenta en uno existente) escribiendo **`/oc`** seguido de tus instrucciones en lenguaje natural (por ejemplo: `/oc quita los silencios, pon zooms suaves en los momentos clave, agrega efectos de sonido de transición, subtítulos dinámicos y haz la miniatura`).
3. El workflow `.github/workflows/opencode.yml` instala OpenCode `v2.4.2`, FFmpeg, ImageMagick, Python, Node y `curl`, ejecuta al agente `video-director` con **`nvidia/minimaxai/minimax-m3.1-flash`** (con reintentos ante 429 y respaldo rápido con **`nvidia/stepfun-ai/step-5-preview`** para texto + imagen) sin timeouts, y coordina a los subagentes.
4. Al terminar, OpenCode responde en el mismo Issue, guarda el progreso en Caché y Artifacts de GitHub Actions, y sube los entregables finales (`< 95 MB`) a `input/output/` en el repositorio.

## Requisitos en GitHub
- En **Settings → Secrets and variables → Actions → Secrets**: agregar **`NVIDIA_API_KEY`** (tu API key `nvapi-...` de [build.nvidia.com](https://build.nvidia.com)).
- *(Opcional)* En **Variables**: agregar `OPENCODE_MODEL`, `OPENCODE_FALLBACK_MODEL` o `OPENCODE_AUDIO_MODEL` si deseas sobrescribir los modelos por defecto sin modificar código.

## Documentación de desarrollo
- `STRUCTURE.md`: Mapa completo de carpetas y archivos.
- `ROADMAP.md`: Fases actuales y mejoras planificadas.
- `AGENTS_DEV.md`: Diseño técnico del director y los 5 subagentes.
- `AI_CONTEXT.md`: Decisiones arquitectónicas y detalles clave del entorno.
- `README_AI.md`: Guía rápida de contexto para asistentes de desarrollo.
