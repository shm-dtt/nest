import type { Grid } from "@/lib/signal";
import { SIGNAL_LEVELS } from "@/utils/constants";

const RGB = SIGNAL_LEVELS.map((l) => {
  const n = parseInt(l.color.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
});

/** Upper bound used for shading inside each band (the top band has no natural ceiling). */
const TOP_DBM = -40;
const FLOOR_DBM = -95;

/**
 * Paint the per-cell signal values into a small canvas (one pixel per cell).
 * Hue = quality band (matches the legend). Within a band, opacity rises with
 * signal strength so you can still see the falloff when one band covers
 * everything. Konva scales the canvas up with smoothing for soft edges.
 */
export function renderHeatmap(values: Float32Array, grid: Grid): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = grid.cols;
  canvas.height = grid.rows;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const img = ctx.createImageData(grid.cols, grid.rows);
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isNaN(v)) continue;
    let idx = SIGNAL_LEVELS.length - 1;
    for (let k = 0; k < SIGNAL_LEVELS.length; k++) {
      if (v >= SIGNAL_LEVELS[k].min) {
        idx = k;
        break;
      }
    }
    const hi = idx === 0 ? TOP_DBM : SIGNAL_LEVELS[idx - 1].min;
    const lo = Number.isFinite(SIGNAL_LEVELS[idx].min) ? SIGNAL_LEVELS[idx].min : FLOOR_DBM;
    const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
    const [r, g, b] = RGB[idx];
    const p = i * 4;
    img.data[p] = r;
    img.data[p + 1] = g;
    img.data[p + 2] = b;
    img.data[p + 3] = Math.round((0.32 + 0.4 * t) * 255);
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
