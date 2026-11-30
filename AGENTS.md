# Director de Edición de Video con OpenCode V2

Este repositorio está configurado para que **OpenCode V2 (`v2.4.2`)** funcione como un estudio profesional de edición de video guiado por instrucciones en lenguaje natural (desde terminal o desde GitHub Issues con `/oc`).

## Estructura de carpetas de trabajo
- `input/` → Videos crudos, audios, logos u objetos/imágenes que dejes para editar o usar en miniaturas.
- `video-projects/<slug>/` → Espacio de trabajo intermedio por proyecto (transcripciones, listas de corte EDL, composiciones de Remotion/HTML, SFX descargados y borradores).
- `output/` → Videos finales masterizados (`.mp4`) y miniaturas finales (`.png` / `.jpg`).
- `.opencode/agents/` → Agente director (`video-director`) y los 5 subagentes especialistas.
- `.opencode/skills/` y `.agents/skills/` → Skills modulares de edición (FFmpeg, Remotion, corte de silencios, diseño sonoro, Openverse SFX, motion graphics, zooms y miniaturas).

## Flujo profesional de edición (Pipeline)
Cuando recibas una instrucción de edición (por `/oc` o en consola):
1. **Inspección inicial (`video-director`)**: Ejecuta `ffprobe` o `.agents/skills/ffmpeg-skill/scripts/probe.py` sobre los archivos en `input/` para conocer resolución, fps, duración, pistas de audio y códecs.
2. **Transcripción y limpieza de silencios (`@silence-cutter`)**: Si hay voz, genera `video-projects/<slug>/transcript.json` ejecutando `node scripts/transcribe-audio.mjs <video> --out video-projects/<slug>/transcript.json` (usa `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` vía NVIDIA NIM con `curl` y razonamiento medio para escuchar audio con timestamps; si falla por cuota código `42`, cae a detección acústica). Luego elimina silencios muertos con `cut-silences` / `ffmpeg-skill/scripts/silence.py`, preservando respiración natural y micro-fades sin clics.
3. **Animaciones, letras, opacidades y zooms (`@motion-zoom-editor`)**: Aplica zooms cinematográficos suaves (`easeOutCubic` / `spring`), animaciones de aparición, subtítulos dinámicos y textos con opacidad cuidada usando Remotion, `vid-motion-graphics` o FFmpeg.
4. **Efectos de sonido e imágenes de la web (`@web-sfx-media`)**: Busca e integra SFX libres de derechos (`openverse-sfx`) e imágenes/B-roll sin marcas de agua sincronizados con los cortes, zooms y apariciones de texto.
5. **Miniaturas (`@thumbnail-creator`)**: Extrae los mejores frames del video o compone objetos/imágenes proporcionados en `input/` con alto contraste, iluminación y tipografía de alto CTR.
6. **Retoques finales y QA (`@final-mastering-qa`)**: Ajusta color, nitidez, normalización de volumen (`loudnorm` -14 LUFS YouTube / -16 LUFS Reels), verifica sincronía A/V e inspecciona frames renderizados antes de entregar en `output/`.

## Reglas obligatorias
- **Nunca sobrescribas ni escribas archivos intermedios dentro de `input/`:** `input/` es solo lectura (nunca guardes ahí archivos `*_loudnorm.mp4` ni temporales). Trabaja siempre en `video-projects/<slug>/` y exporta los entregables finales únicamente en `output/`.
- **Prohibido usar `websearch` (Exa está deshabilitado/es de pago):** Para buscar recursos o consultar la web usa **`webfetch`** o **`curl`** en terminal (por ejemplo las APIs públicas gratuitas de Openverse o Wikimedia Commons).
- **Checkpoints por fase (recuperación ante fallos de cuota):** Mantén actualizado `video-projects/<slug>/checkpoint.json` marcando cada etapa terminada (`probe`, `silence_cut`, `motion_zoom`, `web_sfx_media`, `thumbnail`, `final_qa`) junto con las rutas generadas. Al iniciar o reanudar desde caché, verifica primero `checkpoint.json` y los archivos ya presentes con `ffprobe` para **saltarte cualquier etapa ya completada y válida** y seguir exactamente donde se quedó.
- **Prohibido usar animaciones lineales robóticas** o fades genéricos de 1 propiedad: usa curvas de aceleración (`easeOutCubic`, `spring`) y combina movimiento + opacidad + sonido.
- **Inspección visual por lotes (máximo 4 imágenes por pasada; evita error `At most 8 image(s)`):** Nunca acumules más de 4 imágenes en la sesión con `Read` ni leas PNGs grandes sin comprimir. Para inspeccionar imágenes, frames o hojas de contacto JPEG (`<= 1280px`), ejecuta `node scripts/inspect-images.mjs <rutas...> --prompt "..."`, que envía automáticamente **lotes secuenciales de máximo 4 imágenes por pasada** hasta analizar todas sin saturar el historial de la sesión.
- **Verifica cada exportación** con `ffprobe` / `verify.py` y captura frames de prueba antes de dar por terminado un trabajo.
