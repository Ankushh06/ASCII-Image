/**
 * Pure JavaScript Photo-to-ASCII converter matching the art.txt density ramp.
 * Works both on browser Canvas ImageData and directly in Node.js unit tests.
 */

import { DENSITY_SCALE } from "./animations.js";

export const CHAR_ASPECT = 0.5;

/**
 * Downsample an RGBA buffer to (targetW, targetH) with area box averaging,
 * compositing transparency over white (inkMode) or black (glow).
 */
export function downsampleLuminance(rgba, srcW, srcH, targetW, targetH, inkMode = false) {
  const lum = new Float32Array(targetW * targetH);
  const bg = inkMode ? 255 : 0;

  for (let ty = 0; ty < targetH; ty += 1) {
    const y0 = Math.floor((ty * srcH) / targetH);
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * srcH) / targetH));

    for (let tx = 0; tx < targetW; tx += 1) {
      const x0 = Math.floor((tx * srcW) / targetW);
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * srcW) / targetW));

      let sum = 0;
      let count = 0;
      for (let y = y0; y < y1; y += 1) {
        const rowBase = y * srcW * 4;
        for (let x = x0; x < x1; x += 1) {
          const i = rowBase + x * 4;
          const a = rgba[i + 3] / 255;
          const r = rgba[i] * a + bg * (1 - a);
          const g = rgba[i + 1] * a + bg * (1 - a);
          const b = rgba[i + 2] * a + bg * (1 - a);
          sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
          count += 1;
        }
      }
      lum[ty * targetW + tx] = count > 0 ? sum / count : bg;
    }
  }
  return lum;
}

/**
 * Compute interior Sobel edge magnitude (0..255) without border artifacts.
 */
export function computeSobelEdges(lum, width, height) {
  const edges = new Float32Array(width * height);
  if (width < 3 || height < 3) return edges;

  for (let y = 1; y < height - 1; y += 1) {
    const up = (y - 1) * width;
    const mid = y * width;
    const down = (y + 1) * width;

    for (let x = 1; x < width - 1; x += 1) {
      const a = lum[up + x - 1];
      const b = lum[up + x];
      const c = lum[up + x + 1];
      const d = lum[mid + x - 1];
      const f = lum[mid + x + 1];
      const g = lum[down + x - 1];
      const h = lum[down + x];
      const i = lum[down + x + 1];

      const gx = -a + c - 2 * d + 2 * f - g + i;
      const gy = -a - 2 * b - c + g + 2 * h + i;
      edges[mid + x] = Math.min(255, Math.hypot(gx, gy) * 0.35);
    }
  }
  return edges;
}

/**
 * Convert raw RGBA pixels into a multi-line ASCII art string.
 */
export function rgbaToAscii(rgba, srcW, srcH, options = {}) {
  if (srcW <= 0 || srcH <= 0) return "";

  const targetW = Math.max(20, Math.min(320, Math.round(options.width ?? 180)));
  const targetH = Math.max(1, Math.round(targetW * (srcH / srcW) * CHAR_ASPECT));
  const contrast = options.contrast ?? 1.25;
  const edgeBoost = options.edgeBoost ?? 0.25;
  const inkMode = Boolean(options.inkMode);

  const lum = downsampleLuminance(rgba, srcW, srcH, targetW, targetH, inkMode);

  // Auto-stretch 2nd..98th percentile luminance
  const sorted = Float32Array.from(lum).sort();
  const low = sorted[Math.floor((sorted.length - 1) * 0.02)];
  const high = sorted[Math.floor((sorted.length - 1) * 0.98)];
  const range = high - low;

  for (let i = 0; i < lum.length; i += 1) {
    let val = range > 5 ? ((lum[i] - low) * 255) / range : lum[i];
    val = Math.max(0, Math.min(255, val));
    val = (val - 127.5) * contrast + 127.5;
    lum[i] = Math.max(0, Math.min(255, val));
  }

  if (edgeBoost > 0) {
    const edges = computeSobelEdges(lum, targetW, targetH);
    for (let i = 0; i < lum.length; i += 1) {
      const delta = edges[i] * edgeBoost * 0.9;
      lum[i] = inkMode
        ? Math.max(0, lum[i] - delta)
        : Math.min(255, lum[i] + delta);
    }
  }

  const rampMax = DENSITY_SCALE.length - 1;
  const lines = [];
  for (let y = 0; y < targetH; y += 1) {
    let row = "";
    const rowBase = y * targetW;
    for (let x = 0; x < targetW; x += 1) {
      let intensity = inkMode
        ? (255 - lum[rowBase + x]) / 255
        : lum[rowBase + x] / 255;

      intensity = intensity < 0.06 ? 0 : (intensity - 0.06) / 0.94;
      const idx = Math.max(
        0,
        Math.min(rampMax, Math.floor(intensity * rampMax + 0.5)),
      );
      row += DENSITY_SCALE[idx];
    }
    lines.push(row);
  }

  return lines.join("\n");
}

/**
 * Decode a browser File/Blob image once into an RGBA buffer for instant re-tuning.
 */
export async function decodeImageFile(file, fallbackName = "photo") {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    // Cap working bitmap dimension to keep 4K/12MP phone photos instant
    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return {
      rgba: imgData.data,
      width: canvas.width,
      height: canvas.height,
      sourceWidth: bitmap.width,
      sourceHeight: bitmap.height,
      name: file.name || fallbackName,
    };
  } finally {
    bitmap.close();
  }
}
