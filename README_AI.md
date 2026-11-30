# README_AI — Guía para Asistentes de Desarrollo

> **Nota:** Guía exclusiva para la IA/equipo que desarrolla y mantiene este repositorio. OpenCode en producción nunca lee ni tiene acceso a este archivo.

## Mapa mental rápido al trabajar en este repo
1. **No confundir los dos contextos de IA:**
   - **OpenCode (runtime de video):** Lee `opencode.jsonc`, `AGENTS.md`, `.opencode/agents/*.md`, `.opencode/skills/*` y `.agents/skills/*`.
   - **Asistente de desarrollo (nosotros):** Usa `README.md`, `ROADMAP.md`, `STRUCTURE.md`, `AI_CONTEXT.md`, `AGENTS_DEV.md` y `README_AI.md`. Estos 6 archivos están bloqueados para OpenCode en `.ignore` y `opencode.jsonc`.
2. **Al editar configuración de OpenCode V2 (`v2.4.2`):**
   - Usa siempre claves V2: `permissions` (con `action`, `resource`, `effect`), `shell`, `subagent`, `agents`.
   - Los modelos activos de OpenCode están en `provider.nvidia` (`nvidia/minimaxai/minimax-m3.1-flash` como principal y `nvidia/stepfun-ai/step-5-preview` como respaldo solo texto + imagen) usando `{env:NVIDIA_API_KEY}` y sin timeouts (`timeout: false`). Nemotron queda únicamente en `scripts/transcribe-audio.mjs` vía `curl`.
   - En `.github/workflows/opencode.yml`, la condición de disparo escucha `/oc` y `/opencode` en Issues de `OWNER`/`MEMBER`/`COLLABORATOR` y valida `secrets.NVIDIA_API_KEY`.
3. **Al mantener el repo liviano:**
   - Nunca elimines las exclusiones de `.agents/skills/ffmpeg-skill/` en `.gitignore` o el repo volverá a subir ~60 MB de demos/sitio/docs/PNGs innecesarios.
   - Mantén el proyecto compilando limpio (`npm run build` / `tsc --noEmit`) si tocas archivos de la plantilla base (`src/`, `package.json`, `index.html`).
4. **Licencias:**
   - Todas las skills instaladas en `.agents/skills/` y `.opencode/skills/` se eligieron evitando licencias copyleft (GPL/AGPL) o restrictivas (CC BY-NC). Verifica siempre la licencia antes de añadir nuevas skills o dependencias.
