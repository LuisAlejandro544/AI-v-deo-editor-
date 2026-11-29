---
name: pro-zoom-and-motion
description: Professional camera zoom curves (punch-in, punch-out, Ken Burns, dynamic focus pan), kinetic typography, opacity transitions, and eased motion graphics for Remotion and FFmpeg. Use when creating professional video zooms, text reveals, animated subtitles, or smooth opacity fades.
compatibility: opencode
---

# Professional Zoom & Motion Graphics Skill

Esta skill define las reglas matemáticas y recetas exactas para que los zooms, apariciones de texto y opacidades parezcan hechos por un editor humano profesional (Premiere/After Effects/DaVinci), nunca robóticos ni lineales.

## 1. Reglas de Oro del Zoom Profesional
1. **Nunca uses interpolación lineal en zooms.** Un zoom lineal se ve amateur.
   - En **Remotion**: usa `spring({ frame, fps, config: { damping: 200 } })` (suave sin rebote) o `Easing.bezier(0.22, 1, 0.36, 1)` (`easeOutCubic`).
   - En **FFmpeg**: usa expresiones con `sin(PI*t/2)` o `1 - pow(1 - p, 3)` (ease-out cúbico) en `crop` o `zoompan`, renderizando primero a `2x` o `4x` de resolución (supersampling) para evitar temblores sub-píxel (`jitter`).
2. **Tipos de Zoom de Editor Humano:**
   - **Punch-In de Énfasis (Corte rápido o suave):** Pasar de escala `1.0` a `1.12 - 1.25` en `6-10` frames (corte de énfasis al inicio de una frase clave) o `18-24` frames (acercamiento dramático).
   - **Breathing / Drift Zoom (Ken Burns sutil):** En tomas largas (>3 s), aplicar un zoom continuo imperceptible (`1.0 -> 1.06` en 4 segundos) con leve desplazamiento hacia los ojos o el objeto central.
   - **Focus Pan + Zoom:** Mover `transformOrigin` / punto focal `(fx, fy)` hacia un botón, rostro o gráfica mientras se acerca la cámara, y regresar suavemente a `1.0` al cambiar de idea.
   - **Micro-Overshoot en Gráficas/Tarjetas:** Para tarjetas, flechas o textos pop-up (no para la cámara del rostro), usar `spring({ damping: 14, stiffness: 180 })` para un rebote orgánico de 1–2 %.

## 2. Aparición de Letras, Opacidades y Tipografía Cinética
1. **Nunca hagas fade de opacidad solo.** Combina siempre:
   - `opacity: 0 -> 1` (en 8–12 frames) + `translateY(18px -> 0)` + `scale(0.96 -> 1.0)` o `clip-path` (máscara de revelado).
2. **Escalado por palabra / línea (Stagger):**
   - Retrasa cada palabra o línea `3–5 frames` respecto a la anterior.
   - Destaca la palabra clave con cambio de color, tamaño (`1.08x`), peso (`800`) o un resaltado detrás que se expande de `width: 0% -> 100%`.
3. **Legibilidad profesional:**
   - Sombra suave (`0 6px 24px rgba(0,0,0,0.45)`) o caja traslúcida con `backdrop-filter: blur(8px)`.
   - Respeta márgenes seguros (mínimo 8 % de margen lateral y 14 % inferior en 9:16 por la interfaz de TikTok/Reels/Shorts).

## 3. Receta FFmpeg Anti-Temblor para Zoom Suave (Ease-Out)
Cuando apliques zoom directamente sobre un MP4 con FFmpeg (sin Remotion), escala primero a 2x/4x para suavidad sub-píxel y luego reescala al tamaño final:

```bash
# Ejemplo: Zoom suave de 1.0 a 1.20 entre el segundo 2.0 y 3.0 en video 1920x1080 @ 30fps
ffmpeg -i input.mp4 -vf "\
scale=3840:2160:flags=lanczos,\
crop=w='iw/if(lt(t,2),1,if(lt(t,3),1+0.20*(1-pow(1-(t-2)/1,3)),1.20))':\
h='ih/if(lt(t,2),1,if(lt(t,3),1+0.20*(1-pow(1-(t-2)/1,3)),1.20))':\
x='(iw-ow)/2':y='(ih-oh)/2',\
scale=1920:1080:flags=lanczos" \
-c:a copy output_zoom.mp4
```

## 4. Receta Remotion para Zoom + Aparición de Texto
```tsx
const progress = interpolate(frame, [startFrame, startFrame + 18], [0, 1], {
  extrapolateLeft: 'clamp',
  extrapolateRight: 'clamp',
  easing: Easing.bezier(0.22, 1, 0.36, 1),
});
const scale = interpolate(progress, [0, 1], [1, 1.18]);
const opacity = interpolate(frame, [startFrame, startFrame + 10], [0, 1], {
  extrapolateLeft: 'clamp',
  extrapolateRight: 'clamp',
});
```
