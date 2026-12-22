/**
 * Wi-Fi propagation engine.
 *
 * Model: log-distance path loss + per-wall attenuation along the straight line
 * between transmitter and receiver (the "multi-wall model"). It ignores
 * reflections and diffraction, which is the usual trade-off for an
 * interactive planner — good for comparing placements, not for exact dBm.
 */
import type { FloorPlan, NetworkDevice, WifiBand } from "@/types";
import {
  EXTENDER_GOOD_BACKHAUL,
  EXTENDER_MIN_BACKHAUL,
  RADIO,
  SIGNAL_LEVELS,
  WALL_MATERIALS,
  WORLD,
} from "@/utils/constants";
import { wallsBounds } from "@/lib/geometry";

/** Precomputed, allocation-free representation of the walls for hot loops. */
export interface SignalContext {
  /** Packed [x1, y1, x2, y2, lossDb] per wall. */
  walls: Float64Array;
  wallCount: number;
  metersPerUnit: number;
  band: WifiBand;
}

export interface Source {
  id: string;
  x: number;
  y: number;
  /** dB added to the reference power (≤ 0). */
  txOffset: number;
}

export interface DeviceStatus {
  id: string;
  /** Signal the extender receives from the router (undefined for the router itself). */
  backhaul?: number;
  active: boolean;
}

export function createContext(plan: FloorPlan, band: WifiBand): SignalContext {
  const walls = new Float64Array(plan.walls.length * 5);
  plan.walls.forEach((w, i) => {
    walls[i * 5] = w.x1;
    walls[i * 5 + 1] = w.y1;
    walls[i * 5 + 2] = w.x2;
    walls[i * 5 + 3] = w.y2;
    walls[i * 5 + 4] = WALL_MATERIALS[w.material]?.loss[band] ?? 4;
  });
  return { walls, wallCount: plan.walls.length, metersPerUnit: plan.metersPerUnit, band };
}

/** Total wall attenuation (dB) along the segment a→b. */
export function wallLoss(ctx: SignalContext, ax: number, ay: number, bx: number, by: number): number {
  const w = ctx.walls;
  const rx = bx - ax;
  const ry = by - ay;
  const minX = Math.min(ax, bx);
  const maxX = Math.max(ax, bx);
  const minY = Math.min(ay, by);
  const maxY = Math.max(ay, by);
  let loss = 0;
  for (let i = 0, o = 0; i < ctx.wallCount; i++, o += 5) {
    const x1 = w[o], y1 = w[o + 1], x2 = w[o + 2], y2 = w[o + 3];
    // Cheap bounding-box rejection before the exact test.
    if ((x1 < minX && x2 < minX) || (x1 > maxX && x2 > maxX)) continue;
    if ((y1 < minY && y2 < minY) || (y1 > maxY && y2 > maxY)) continue;
    const sx = x2 - x1;
    const sy = y2 - y1;
    const denom = rx * sy - ry * sx;
    if (denom > -1e-9 && denom < 1e-9) continue; // parallel
    const qx = x1 - ax;
    const qy = y1 - ay;
    const t = (qx * sy - qy * sx) / denom;
    if (t < 0 || t > 1) continue;
    const u = (qx * ry - qy * rx) / denom;
    if (u < 0 || u > 1) continue;
    loss += w[o + 4];
  }
  return loss;
}

/** Received signal (dBm) at (x, y) from a single source. */
export function rssiFrom(ctx: SignalContext, s: Source, x: number, y: number): number {
  const { rssiAt1m, exponent } = RADIO[ctx.band];
  const dx = x - s.x;
  const dy = y - s.y;
  const meters = Math.max(0.5, Math.sqrt(dx * dx + dy * dy) * ctx.metersPerUnit);
  return rssiAt1m + s.txOffset - 10 * exponent * Math.log10(meters) - wallLoss(ctx, s.x, s.y, x, y);
}

/**
 * Resolve devices into active transmitters. An extender can only rebroadcast
 * what it receives: with a weak link to the router its effective output drops,
 * and below EXTENDER_MIN_BACKHAUL it is effectively offline.
 */
export function resolveSources(
  ctx: SignalContext,
  devices: NetworkDevice[]
): { sources: Source[]; status: DeviceStatus[] } {
  const router = devices.find((d) => d.type === "router");
  if (!router) return { sources: [], status: [] };
  const sources: Source[] = [{ id: router.id, x: router.x, y: router.y, txOffset: 0 }];
  const status: DeviceStatus[] = [{ id: router.id, active: true }];
  const routerSource = sources[0];
  for (const d of devices) {
    if (d.type !== "extender") continue;
    const backhaul = rssiFrom(ctx, routerSource, d.x, d.y);
    const active = backhaul >= EXTENDER_MIN_BACKHAUL;
    status.push({ id: d.id, backhaul, active });
    if (active) {
      sources.push({
        id: d.id,
        x: d.x,
        y: d.y,
        txOffset: Math.min(0, backhaul - EXTENDER_GOOD_BACKHAUL),
      });
    }
  }
  return { sources, status };
}

export function bestRssi(ctx: SignalContext, sources: Source[], x: number, y: number): number {
  let best = -120;
  for (const s of sources) {
    const v = rssiFrom(ctx, s, x, y);
    if (v > best) best = v;
  }
  return best;
}

/* ------------------------------------------------------------------------ */
/* Grid, interior detection and coverage                                    */
/* ------------------------------------------------------------------------ */

export interface Grid {
  cell: number;
  cols: number;
  rows: number;
  /** 1 where the cell is inside the home. */
  inside: Uint8Array;
  insideCount: number;
}

/**
 * Figure out which grid cells are "inside the home" so the heatmap, stats and
 * optimizer ignore the empty space around the plan.
 *
 * Walls are rasterised and thickened enough to close door openings, then we
 * flood-fill from the canvas border: anything the flood can't reach is
 * interior. Falls back to the walls' bounding box when the walls don't form an
 * enclosure (e.g. a half-drawn plan).
 */
export function computeGrid(plan: FloorPlan, cell = 8): Grid {
  const cols = Math.ceil(WORLD.width / cell);
  const rows = Math.ceil(WORLD.height / cell);
  const n = cols * rows;
  const inside = new Uint8Array(n);
  const bounds = wallsBounds(plan.walls);

  if (!bounds) {
    inside.fill(1);
    return { cell, cols, rows, inside, insideCount: n };
  }

  // Close gaps up to ~1.8 m (doorways, wide windows) on each side of every wall.
  const mpu = plan.metersPerUnit;
  const radius = Math.max(1, Math.min(12, Math.round(0.9 / mpu / cell)));

  const blocked = new Uint8Array(n);
  for (const w of plan.walls) {
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    const steps = Math.max(1, Math.ceil(len / (cell / 2)));
    for (let s = 0; s <= steps; s++) {
      const cx = Math.floor((w.x1 + ((w.x2 - w.x1) * s) / steps) / cell);
      const cy = Math.floor((w.y1 + ((w.y2 - w.y1) * s) / steps) / cell);
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dy * dy > radius * radius) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (x >= 0 && y >= 0 && x < cols && y < rows) blocked[y * cols + x] = 1;
        }
      }
    }
  }

  // Flood fill from the border through unblocked cells.
  const outside = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  const push = (i: number) => {
    if (!outside[i] && !blocked[i]) {
      outside[i] = 1;
      queue[tail++] = i;
    }
  };
  for (let x = 0; x < cols; x++) {
    push(x);
    push((rows - 1) * cols + x);
  }
  for (let y = 0; y < rows; y++) {
    push(y * cols);
    push(y * cols + cols - 1);
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % cols;
    if (x > 0) push(i - 1);
    if (x < cols - 1) push(i + 1);
    if (i >= cols) push(i - cols);
    if (i < n - cols) push(i + cols);
  }

  // Undo the thickening on the outer side of exterior walls: grow "outside"
  // back by the same round radius (a square/diamond growth would leave a strip
  // outside slanted walls counted as interior).
  const grown = outside.slice();
  for (let i = 0; i < n; i++) {
    if (!outside[i]) continue;
    const x = i % cols;
    const y = (i - x) / cols;
    // Only cells on the edge of the outside region can reach new cells.
    const edge =
      (x > 0 && !outside[i - 1]) ||
      (x < cols - 1 && !outside[i + 1]) ||
      (y > 0 && !outside[i - cols]) ||
      (y < rows - 1 && !outside[i + cols]);
    if (!edge) continue;
    for (let dy = -radius; dy <= radius; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= rows) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= cols || dx * dx + dy * dy > radius * radius) continue;
        grown[yy * cols + xx] = 1;
      }
    }
  }
  outside.set(grown);

  let insideCount = 0;
  for (let i = 0; i < n; i++) {
    if (!outside[i]) {
      inside[i] = 1;
      insideCount++;
    }
  }

  // Sanity check: if the walls don't enclose a meaningful area, use the bounding box.
  const bboxCells =
    (Math.ceil(bounds.maxX / cell) - Math.floor(bounds.minX / cell)) *
    (Math.ceil(bounds.maxY / cell) - Math.floor(bounds.minY / cell));
  if (insideCount < bboxCells * 0.25) {
    inside.fill(0);
    insideCount = 0;
    const x0 = Math.max(0, Math.floor(bounds.minX / cell));
    const x1 = Math.min(cols - 1, Math.ceil(bounds.maxX / cell));
    const y0 = Math.max(0, Math.floor(bounds.minY / cell));
    const y1 = Math.min(rows - 1, Math.ceil(bounds.maxY / cell));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        inside[y * cols + x] = 1;
        insideCount++;
      }
  }

  return { cell, cols, rows, inside, insideCount };
}

export function isInside(grid: Grid, x: number, y: number): boolean {
  const cx = Math.floor(x / grid.cell);
  const cy = Math.floor(y / grid.cell);
  if (cx < 0 || cy < 0 || cx >= grid.cols || cy >= grid.rows) return false;
  return grid.inside[cy * grid.cols + cx] === 1;
}

/** Signal at the center of every grid cell (NaN outside the home). */
export function computeHeatmap(ctx: SignalContext, sources: Source[], grid: Grid): Float32Array {
  const values = new Float32Array(grid.cols * grid.rows).fill(NaN);
  const half = grid.cell / 2;
  for (let cy = 0; cy < grid.rows; cy++) {
    for (let cx = 0; cx < grid.cols; cx++) {
      const i = cy * grid.cols + cx;
      if (!grid.inside[i]) continue;
      values[i] = bestRssi(ctx, sources, cx * grid.cell + half, cy * grid.cell + half);
    }
  }
  return values;
}

export interface Coverage {
  /** Fraction of the home area in each SIGNAL_LEVELS bucket (same order). */
  shares: number[];
  average: number;
  worst: number;
}

export function computeCoverage(values: Float32Array): Coverage {
  const counts = SIGNAL_LEVELS.map(() => 0);
  let total = 0;
  let sum = 0;
  let worst = 0;
  for (const v of values) {
    if (Number.isNaN(v)) continue;
    const idx = SIGNAL_LEVELS.findIndex((l) => v >= l.min);
    counts[idx]++;
    total++;
    sum += v;
    if (total === 1 || v < worst) worst = v;
  }
  return {
    shares: counts.map((c) => (total ? c / total : 0)),
    average: total ? sum / total : NaN,
    worst,
  };
}

/* ------------------------------------------------------------------------ */
/* Placement optimizer                                                      */
/* ------------------------------------------------------------------------ */

/**
 * Score of a placement: average signal with each sample capped at -55 dBm
 * (beyond that, more signal doesn't help anyone) and an extra penalty for
 * dead zones. This rewards even coverage over a hot spot next to the router.
 */
function sampleScore(v: number): number {
  const capped = Math.min(v, -55);
  return v < -80 ? capped - 15 : capped;
}

function cellCenters(grid: Grid, stride: number): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  const half = grid.cell / 2;
  for (let cy = 0; cy < grid.rows; cy += stride)
    for (let cx = 0; cx < grid.cols; cx += stride)
      if (grid.inside[cy * grid.cols + cx])
        pts.push({ x: cx * grid.cell + half, y: cy * grid.cell + half });
  return pts;
}

function pickStride(grid: Grid, target: number): number {
  return Math.max(1, Math.round(Math.sqrt(grid.insideCount / target)));
}

const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Find the best position for one device (the router, or a new/existing
 * extender) while keeping the others fixed. Coarse grid search over the
 * interior, then a local refinement around the best few candidates.
 * Yields to the browser periodically so the UI stays responsive.
 */
export async function findBestSpot(
  plan: FloorPlan,
  band: WifiBand,
  devices: NetworkDevice[],
  target: { id: string; type: NetworkDevice["type"] },
  onProgress?: (fraction: number) => void
): Promise<{ x: number; y: number; score: number } | null> {
  const ctx = createContext(plan, band);
  const grid = computeGrid(plan);
  if (!grid.insideCount) return null;

  const samples = cellCenters(grid, pickStride(grid, 900));
  const others = devices.filter((d) => d.id !== target.id);

  const evaluate = (x: number, y: number) => {
    const placed: NetworkDevice[] = [...others, { id: target.id, type: target.type, x, y }];
    const { sources } = resolveSources(ctx, placed);
    let total = 0;
    for (const p of samples) {
      const v = bestRssi(ctx, sources, p.x, p.y);
      // Small uncapped term breaks ties toward overall stronger coverage.
      total += sampleScore(v) + 0.05 * Math.max(v, -95);
    }
    return total / samples.length;
  };

  const coarseStride = pickStride(grid, 320);
  const candidates = cellCenters(grid, coarseStride);
  const scored: { x: number; y: number; score: number }[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    scored.push({ ...c, score: evaluate(c.x, c.y) });
    if (i % 12 === 0) {
      onProgress?.((i / candidates.length) * 0.75);
      await nextFrame();
    }
  }
  scored.sort((a, b) => b.score - a.score);

  // Refine around the top candidates with a finer step.
  let best = scored[0];
  if (!best) return null;
  const span = coarseStride * grid.cell;
  const step = Math.max(grid.cell, span / 4);
  const top = scored.slice(0, 3);
  for (let t = 0; t < top.length; t++) {
    const c = top[t];
    for (let dy = -span; dy <= span; dy += step) {
      for (let dx = -span; dx <= span; dx += step) {
        const x = c.x + dx;
        const y = c.y + dy;
        if (!isInside(grid, x, y)) continue;
        const score = evaluate(x, y);
        if (score > best.score) best = { x, y, score };
      }
    }
    onProgress?.(0.75 + ((t + 1) / top.length) * 0.25);
    await nextFrame();
  }
  return best;
}
