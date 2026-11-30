---
name: web-images-and-thumbnails
description: Search and download free watermark-free web images (Openverse, Wikimedia Commons) and create high-CTR YouTube or vertical video thumbnails by extracting crisp frames from video or compositing user-provided objects, cutouts, lighting, and bold typography. Use when asked for web images, B-roll photos, or creating video thumbnails.
compatibility: opencode
---

# Web Images & Pro Thumbnails Skill

Esta skill permite:
1. Buscar y descargar imágenes libres de derechos (CC0/CC-BY/Dominio público) de la web **sin marcas de agua**.
2. Crear miniaturas profesionales a partir de un video o combinando objetos/logos/imágenes colocados en `input/`.

## 1. Búsqueda y Descarga de Imágenes Web sin Marcas de Agua
Usa **`webfetch`** o **`curl`** en terminal (nunca `websearch`, que está deshabilitado) consultando la API pública de **Openverse** (`https://api.openverse.org/v1/images/`) o **Wikimedia Commons** (`https://commons.wikimedia.org/w/api.php`), verificando siempre dimensiones (`width >= 1000`), formato válido (`file <imagen>`) y ausencia de errores HTTP:

```bash
# Buscar imágenes en Openverse (sin API key requerida para consultas básicas)
curl -fsSL "https://api.openverse.org/v1/images/?q=microphone+studio&license_type=commercial&page_size=5" \
  | jq -r '.results[] | "\(.title) | \(.width)x\(.height) | \(.license) | \(.url)"'
```

Descarga los recursos seleccionados en `video-projects/<slug>/media/` y verifica que realmente sean imágenes válidas (`ffprobe` o `identify` de ImageMagick) antes de insertarlos en el video.

## 2. Extraer los Mejores Frames de un Video para Miniaturas
En lugar de tomar un frame al azar (que puede salir borroso o con los ojos cerrados), genera una hoja de contacto o extrae los frames más representativos usando el filtro `thumbnail` y detección de nitidez:

```bash
# Extrae 6 frames candidatos representativos del video
mkdir -p video-projects/<slug>/thumb-candidates
ffmpeg -i input/video.mp4 -vf "thumbnail=150,scale=1280:-1" -vsync vfr -frames:v 6 video-projects/<slug>/thumb-candidates/cand_%02d.png
```

Inspecciona los candidatos con `node scripts/inspect-images.mjs video-projects/<slug>/thumb-candidates --prompt "Elige el frame más nítido y expresivo"` (envía automáticamente lotes de máximo 4 imágenes por pasada hasta revisar todos sin exceder el límite de 8 imágenes de la API) y mide varianza Laplaciana si necesitas desempate.

## 3. Composición Profesional de Miniaturas (1280×720 o 1080×1920)
Tanto si partes de un frame del video como de objetos en `input/` (logos, capturas, productos):

1. **Jerarquía visual (Regla de 3 elementos máximo):**
   - **Fondo:** Frame del video con leve desenfoque (`boxblur=4`) o gradiente oscuro + viñeta para dar profundidad.
   - **Sujeto / Objetos:** Persona u objeto principal en primer plano con aumento sutil de contraste/saturación, sombra paralela o resplandor trasero (*rim light* / *glow*) para separarlo del fondo.
   - **Texto corto de alto impacto:** Máximo 2–4 palabras en tipografía gruesa (`Impact` / `Montserrat ExtraBold` / `Inter Black`), con contorno oscuro o sombra fuerte para lectura inmediata incluso en pantalla de teléfono.

2. **Métodos de renderizado recomendados:**
   - **Opción A (HTML/CSS + Chromium/Playwright o Remotion `npx remotion still`):** Máxima calidad tipográfica, sombras multicapa, badges, flechas SVG, resplandores radiales y composición exacta a `1280x720`.
   - **Opción B (FFmpeg + ImageMagick):** Ideal para composición rápida por línea de comandos cuando se combinan fondos, objetos PNG transparentes y textos con borde.

```bash
# Ejemplo rápido con ImageMagick combinando fondo + objeto PNG + texto con contorno:
convert fondo.png \
  \( objeto.png -resize 520x520 \) -gravity east -geometry +60+20 -composite \
  -gravity west -font DejaVu-Sans-Bold -pointsize 92 \
  -stroke black -strokewidth 10 -annotate +70-40 "EDICIÓN PRO" \
  -stroke none -fill "#FFE600" -annotate +70-40 "EDICIÓN PRO" \
  output/thumbnail.png
```

3. **Verificación final de la miniatura:**
   - Verifica dimensiones exactas (`1280x720` para YouTube 16:9, `1080x1920` para Shorts/Reels).
   - Comprueba peso `< 2 MB` (para YouTube).
   - Simula vista pequeña (escala al 25 %) para confirmar que el texto y los objetos se entienden al instante.
