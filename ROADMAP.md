# Roadmap de Desarrollo

> **Nota:** Documento interno de desarrollo. Ignorado por OpenCode en ejecución.

## Fase 1 — Infraestructura Base (Completada)
- [x] Workflow de GitHub Actions con OpenCode V2 (`v2.4.2`) activado con `/oc` en Issues.
- [x] Autenticación mediante `NVIDIA_API_KEY` (NVIDIA NIM) con modelo principal `nvidia/minimaxai/minimax-m3.1-flash`, respaldo `nvidia/stepfun-ai/step-5-preview` para OpenCode (texto + imagen) y transcripción de audio en `scripts/transcribe-audio.mjs` vía `curl` sin timeouts.
- [x] Instalación de 19 *skills* profesionales (`.agents/skills/` y `.opencode/skills/`): `ffmpeg-skill`, suite oficial de Remotion, `cut-silences`, `cut-mistakes`, `openverse-sfx`, `sound-design-foley`, `audio-mixing-mastering`, `pro-zoom-and-motion` y `web-images-and-thumbnails`.
- [x] Configuración del agente director (`video-director`) y 5 subagentes especializados.
- [x] Limpieza de `.gitignore` para mantener el repo ligero (~4.09 MB).

## Fase 2 — Pruebas Reales y Calibración de Estilo
- [ ] Ejecutar primeras pruebas reales desde GitHub Issues con clips cortos en `input/`.
- [ ] Ajustar umbrales de `silence-cutter` (duración mínima de pausa y padding en ms) según el ritmo de voz preferido.
- [ ] Definir presets de marca reutilizables (fuentes, colores de subtítulos y estilo de miniaturas) en `video-projects/` o `AGENTS.md`.
- [ ] Evaluar si se activa `OPENCODE_MODEL` con un modelo alternativo de pago para tareas puntuales de mayor complejidad.

## Fase 3 — Automatización Avanzada
- [ ] Soporte automático de doble exportación en una sola orden (16:9 YouTube + 9:16 Reels/Shorts).
- [ ] Plantillas reutilizables de Remotion listas para intros, *lower-thirds* y miniaturas.
- [ ] Flujo opcional de subida o descarga directa de entregables desde almacenamiento externo si superan la retención de Artifacts.
