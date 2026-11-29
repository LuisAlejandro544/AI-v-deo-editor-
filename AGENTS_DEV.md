# Documentación de Desarrollo de Agentes (`AGENTS_DEV.md`)

> **Nota:** Documento interno para desarrolladores. OpenCode en ejecución usa `/AGENTS.md` y `.opencode/agents/*.md`, y tiene bloqueado leer este archivo.

## Arquitectura Multi-Agente (OpenCode V2)

El sistema sigue el patrón **Director + 5 Subagentes Especializados** usando formato nativo V2 (`permissions`, `shell`, `subagent`):

| Agente | Modo | Rol en el pipeline | Skills principales |
| :--- | :--- | :--- | :--- |
| `video-director` | `primary` | Inspecciona `input/`, planifica la edición y delega en orden a los 5 subagentes (`minimax-m3.1-flash` medio). | `edit-video`, `short-form-edit`, `video-storytelling` |
| `silence-cutter` | `subagent` | Transcribe voz con `scripts/transcribe-audio.mjs` (`curl` + Nemotron Omni) o `silence.py` y corta silencios sin clics. | `cut-silences`, `cut-mistakes`, `ffmpeg-skill` |
| `motion-zoom-editor` | `subagent` | Aplica zooms no lineales (`easeOutCubic`/`spring`), letras animadas, opacidades y gráficos (`minimax-m3.1-flash` medio). | `pro-zoom-and-motion`, `remotion-*`, `vid-motion-graphics`, `short-form-edit`, `ffmpeg-skill` |
| `web-sfx-media` | `subagent` | Busca SFX e imágenes libres sin marcas de agua con `webfetch`/`curl` (`minimax-m3.1-flash`) y mezcla con *ducking*. | `openverse-sfx`, `sound-design-foley`, `web-images-and-thumbnails`, `ffmpeg-skill` |
| `thumbnail-creator` | `subagent` | Extrae mejores frames del video o compone objetos de `input/` en miniaturas de alto CTR (`minimax-m3.1-flash` medio). | `web-images-and-thumbnails`, `remotion-render`, `ffmpeg-skill` |
| `final-mastering-qa` | `subagent` | Revisión técnica/visual (`minimax-m3.1-flash`), color, `loudnorm` (-14/-16 LUFS), fades y hoja de contacto. | `audio-mixing-mastering`, `ffmpeg-skill`, `video-storytelling`, `remotion-render` |

## Reglas de diseño para modificar agentes
- Los subagentes tienen `subagent: deny` para evitar recursión infinita; solo `video-director` delega.
- Los campos de configuración en `opencode.jsonc` y el frontmatter usan sintaxis nativa V2 (`permissions`, `shell`, `subagent`; nunca `permission`, `bash`, `task` de V1).
- Para mantener consistencia entre desarrollo y runtime, cualquier cambio de capacidades de edición debe reflejarse en `.opencode/agents/*.md` y probarse sobre `input/` → `video-projects/` → `output/`.
