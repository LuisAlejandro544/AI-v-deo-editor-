# Estructura del Proyecto

> **Nota:** Documento interno de desarrollo. Ignorado por OpenCode en ejecución.

```text
.
├── .github/
│   └── workflows/
│       └── opencode.yml              # GitHub Action (OpenCode v2.4.2) activada con /oc en Issues
├── .opencode/
│   ├── agents/                       # Agente director y 5 subagentes especialistas (formato V2)
│   │   ├── video-director.md         # Agente principal (mode: primary)
│   │   ├── silence-cutter.md         # Subagente: limpieza de silencios
│   │   ├── motion-zoom-editor.md     # Subagente: animaciones, zooms, letras y opacidades
│   │   ├── web-sfx-media.md          # Subagente: SFX e imágenes web con ducking
│   │   ├── thumbnail-creator.md      # Subagente: creación de miniaturas
│   │   └── final-mastering-qa.md     # Subagente: color, LUFS y QA final
│   └── skills/                       # Skills personalizadas del proyecto
│       ├── pro-zoom-and-motion/      # Curvas de zoom easeOut/spring y tipografía cinética
│       └── web-images-and-thumbnails/# Búsqueda libre de imágenes y composición de miniaturas
├── .agents/
│   └── skills/                       # 17 skills externas instaladas (MIT / Remotion oficial)
│       ├── ffmpeg-skill/             # 42 scripts Python + FFmpeg (solo runtime en Git)
│       ├── remotion-*/               # Reglas oficiales de Remotion (markup, captions, render...)
│       ├── cut-silences/ & cut-mistakes/
│       ├── openverse-sfx/ & sound-design-foley/ & audio-mixing-mastering/
│       └── edit-video/ & short-form-edit/ & video-storytelling/ & vid-motion-graphics/
├── input/                            # Videos crudos, audios, logos u objetos de entrada
├── output/                           # Entregables finales (ignorados en Git; subidos como Artifact)
├── video-projects/                   # Carpeta temporal de trabajo por edición (ignorada en Git)
├── AGENTS.md                         # Instrucciones operativas leídas por OpenCode en ejecución
├── opencode.jsonc                    # Configuración nativa OpenCode V2 (modelo y permisos)
├── skills-lock.json                  # Registro de versiones de skills instaladas
├── .ignore                           # Oculta los docs de desarrollo a OpenCode (ripgrep/glob)
├── .gitignore                        # Excluye ~60 MB de extras de skills, temporales y outputs
├── .env.example                      # Plantilla de variables (incluye NVIDIA_API_KEY)
├── scripts/                          # Scripts auxiliares del pipeline (transcripción con Nemotron Omni vía curl)
│   ├── transcribe-audio.mjs          # Extrae MP3 16kHz mono y transcribe vía curl contra NVIDIA NIM
│   ├── lib/audio-transcript.mjs      # Lógica pura de chunking, parseo SSE/JSON, SRT y errores NVIDIA NIM
│   └── transcribe-audio.test.mjs     # Pruebas unitarias (node --test)
├── src/                              # Aplicación web mínima base del entorno (Hello World)
└── [Docs solo para desarrollo]       # README.md, ROADMAP.md, STRUCTURE.md, AI_CONTEXT.md,
                                      # AGENTS_DEV.md, README_AI.md (bloqueados para OpenCode)
```
