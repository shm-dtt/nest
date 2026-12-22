/**
 * Automatic wall extraction from a floor-plan image — runs fully in the
 * browser, no server or API key needed.
 *
 * Pipeline:
 *   1. Downscale + grayscale, binarise with Otsu's threshold (user-adjustable).
 *   2. Stroke-thickness map: for each dark pixel, min(horizontal run, vertical run).
 *      Walls are drawn thick; text, furniture, dimension lines and door swings
 *      are thin. We estimate the thin-stroke width and keep only thicker ink.
 *   3. Scan rows for long horizontal runs and group adjacent rows into wall
 *      "bands" (same for columns → vertical walls). A band gives a wall's
 *      centerline, extent and thickness.
 *   4. Merge collinear pieces, drop blobs, and snap endpoints onto the
 *      centerline of the perpendicular wall they touch so corners close.
 *
 * Limitations: only horizontal/vertical walls are detected (true for most
 * plans); diagonal walls must be drawn by hand.
 */

export interface DetectionOptions {
  /** 0–100. 50 = automatic threshold; higher picks up lighter/greyer lines. */
  sensitivity: number;
  /** 0–100. 50 = automatic; higher keeps thinner lines, lower ignores more. */
  detail: number;
}

export const DEFAULT_DETECTION: DetectionOptions = { sensitivity: 50, detail: 50 };

export interface DetectedWall {
  /** Coordinates normalised to 0–1 of the image width/height. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Stroke thickness in working pixels — used to tell exterior from interior walls. */
  thickness: number;
  isThick: boolean;
}

export interface DetectionResult {
  walls: DetectedWall[];
  ms: number;
}

const MAX_DIM = 1000;

interface Seg {
  /** Centerline coordinate across the wall (y for horizontal, x for vertical). */
  c: number;
  a: number;
  b: number;
  t: number;
}

export function detectWalls(img: HTMLImageElement, opts: DetectionOptions = DEFAULT_DETECTION): DetectionResult {
  const started = performance.now();
  const scale = Math.min(1, MAX_DIM / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { walls: [], ms: 0 };
  ctx.fillStyle = "#fff"; // transparent PNGs → white paper
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const walls = detectWallsInPixels(data, w, h, opts);
  return { walls, ms: Math.round(performance.now() - started) };
}

/** Pure pixel pipeline (RGBA buffer in, normalised walls out). Exported for testing. */
export function detectWallsInPixels(
  data: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  opts: DetectionOptions = DEFAULT_DETECTION
): DetectedWall[] {
  // 1. Grayscale + threshold
  const n = w * h;
  const gray = new Uint8Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const g = (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000;
    gray[i] = g;
    hist[gray[i]]++;
  }
  const otsu = otsuThreshold(hist, n);
  const threshold = clamp(otsu + (opts.sensitivity - 50) * 2.2, 10, 245);

  const dark = new Uint8Array(n);
  let darkCount = 0;
  for (let i = 0; i < n; i++) {
    if (gray[i] < threshold) {
      dark[i] = 1;
      darkCount++;
    }
  }
  // Light-on-dark (inverted / dark-mode) plans: flip.
  if (darkCount > n * 0.5) {
    for (let i = 0; i < n; i++) dark[i] ^= 1;
  }

  // 2. Stroke thickness map
  const hrun = new Uint16Array(n);
  const vrun = new Uint16Array(n);
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      if (!dark[y * w + x]) {
        x++;
        continue;
      }
      const start = x;
      while (x < w && dark[y * w + x]) x++;
      const len = Math.min(65535, x - start);
      for (let k = start; k < x; k++) hrun[y * w + k] = len;
    }
  }
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (!dark[y * w + x]) {
        y++;
        continue;
      }
      const start = y;
      while (y < h && dark[y * w + x]) y++;
      const len = Math.min(65535, y - start);
      for (let k = start; k < y; k++) vrun[k * w + x] = len;
    }
  }
  const MAXT = 80;
  const thick = new Uint8Array(n);
  const thHist = new Uint32Array(MAXT + 1);
  for (let i = 0; i < n; i++) {
    if (!dark[i]) continue;
    const t = Math.min(MAXT, hrun[i], vrun[i]);
    thick[i] = t;
    thHist[t]++;
  }

  const autoMin = estimateMinWallThickness(thHist);
  const detailFactor = Math.pow(2, (50 - opts.detail) / 35); // 0→2.7x, 100→0.37x
  const minT = Math.max(1, Math.round(autoMin * detailFactor));

  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (thick[i] >= minT) mask[i] = 1;

  // 3. Bands
  const maxDim = Math.max(w, h);
  const minLen = Math.max(minT * 3, maxDim * 0.02);
  const horizontal = extractBands(mask, w, h, false, minLen);
  const vertical = extractBands(mask, w, h, true, minLen);

  // 4. Clean up
  const maxThickness = Math.max(minT * 8, maxDim * 0.06);
  const keep = (s: Seg) => s.t <= maxThickness && s.b - s.a >= Math.max(minLen, s.t * 2.5);
  const pairDist = Math.max(4, maxDim * 0.014);
  const hs = mergeCollinear(collapseDoubleLines(horizontal.filter(keep), pairDist), minT);
  const vs = mergeCollinear(collapseDoubleLines(vertical.filter(keep), pairDist), minT);
  snapEndpoints(hs, vs);
  snapEndpoints(vs, hs);

  // Exterior walls are usually noticeably thicker than partitions.
  const all = [...hs, ...vs];
  // Compare against the typical partition thickness (lower quartile by length).
  const partitionT = weightedPercentile(all.map((s) => ({ v: s.t, w: s.b - s.a })), 0.25);
  const isThick = (t: number) => t >= partitionT * 1.35 && t - partitionT >= 2;

  const walls: DetectedWall[] = [
    ...hs.map((s) => ({ x1: s.a / w, y1: s.c / h, x2: s.b / w, y2: s.c / h, thickness: s.t, isThick: isThick(s.t) })),
    ...vs.map((s) => ({ x1: s.c / w, y1: s.a / h, x2: s.c / w, y2: s.b / h, thickness: s.t, isThick: isThick(s.t) })),
  ];
  return walls;
}

/* ------------------------------------------------------------------------ */

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function otsuThreshold(hist: Uint32Array, total: number): number {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  // Otsu splits ink from paper; bias slightly toward ink so anti-aliased edges count.
  return threshold + 1;
}

/**
 * Decide how thick a stroke must be to count as a wall.
 * - If the most common stroke is already thick (≥4px), walls dominate the ink → keep ≥ half that.
 * - If thin strokes dominate but there's a real population of much thicker ink, that's the walls.
 * - Otherwise it's a thin-line drawing: keep everything and rely on length filtering.
 */
function estimateMinWallThickness(hist: Uint32Array): number {
  let mode = 1;
  for (let t = 1; t < hist.length; t++) if (hist[t] > hist[mode]) mode = t;
  if (mode >= 4) return Math.max(2, Math.round(mode * 0.5));

  const total = hist.reduce((a, b) => a + b, 0);
  const cut = mode * 2 + 1;
  let above = 0;
  for (let t = cut; t < hist.length; t++) above += hist[t];
  if (total && above / total >= 0.1) return cut;
  return 1;
}

function extractBands(mask: Uint8Array, w: number, h: number, vertical: boolean, minLen: number): Seg[] {
  const lines = vertical ? w : h;
  const span = vertical ? h : w;
  const at = vertical ? (line: number, pos: number) => mask[pos * w + line] : (line: number, pos: number) => mask[line * w + pos];

  interface Band {
    start: number;
    lastA: number;
    lastB: number;
    as: number[];
    bs: number[];
    seen: boolean;
  }
  let active: Band[] = [];
  const out: Seg[] = [];

  const close = (b: Band, end: number) => {
    const a = median(b.as);
    const bb = median(b.bs);
    out.push({ c: (b.start + end) / 2, a, b: bb, t: end - b.start + 1 });
  };

  for (let line = 0; line < lines; line++) {
    for (const b of active) b.seen = false;
    let pos = 0;
    while (pos < span) {
      if (!at(line, pos)) {
        pos++;
        continue;
      }
      const a = pos;
      while (pos < span && at(line, pos)) pos++;
      const bEnd = pos - 1;
      if (bEnd - a + 1 < minLen) continue;

      // Continue the band with the best overlap from the previous line.
      let match: Band | null = null;
      let bestOverlap = 0;
      for (const band of active) {
        if (band.seen) continue;
        const overlap = Math.min(bEnd, band.lastB) - Math.max(a, band.lastA);
        const shorter = Math.min(bEnd - a, band.lastB - band.lastA);
        if (overlap > shorter * 0.6 && overlap > bestOverlap) {
          bestOverlap = overlap;
          match = band;
        }
      }
      if (match) {
        match.lastA = a;
        match.lastB = bEnd;
        match.as.push(a);
        match.bs.push(bEnd);
        match.seen = true;
      } else {
        active.push({ start: line, lastA: a, lastB: bEnd, as: [a], bs: [bEnd], seen: true });
      }
    }
    const still: Band[] = [];
    for (const b of active) {
      if (b.seen) still.push(b);
      else close(b, line - 1);
    }
    active = still;
  }
  for (const b of active) close(b, lines - 1);
  return out;
}

/**
 * CAD-style plans draw each wall as two thin parallel lines (its two faces).
 * Collapse such pairs into a single wall on the middle line.
 */
function collapseDoubleLines(segs: Seg[], maxGap: number): Seg[] {
  const sorted = [...segs].sort((p, q) => p.c - q.c);
  const used = new Uint8Array(sorted.length);
  const out: Seg[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (used[i]) continue;
    const s = sorted[i];
    let partner = -1;
    for (let j = i + 1; j < sorted.length && sorted[j].c - s.c <= maxGap; j++) {
      if (used[j]) continue;
      const q = sorted[j];
      const overlap = Math.min(s.b, q.b) - Math.max(s.a, q.a);
      if (overlap >= Math.min(s.b - s.a, q.b - q.a) * 0.7 && q.c - s.c > (s.t + q.t) / 2) {
        partner = j;
        break;
      }
    }
    if (partner >= 0) {
      const q = sorted[partner];
      used[partner] = 1;
      out.push({
        c: (s.c + q.c) / 2,
        a: Math.min(s.a, q.a),
        b: Math.max(s.b, q.b),
        t: q.c - s.c + (s.t + q.t) / 2,
      });
    } else {
      out.push({ ...s });
    }
  }
  return out;
}

function mergeCollinear(segs: Seg[], minT: number): Seg[] {
  const sorted = [...segs].sort((p, q) => p.c - q.c || p.a - q.a);
  const merged: Seg[] = [];
  for (const s of sorted) {
    const gapTol = Math.max(2, minT);
    const target = merged.find(
      (m) =>
        Math.abs(m.c - s.c) <= Math.max(m.t, s.t) / 2 + 1 &&
        s.a <= m.b + gapTol &&
        s.b >= m.a - gapTol
    );
    if (target) {
      const lm = target.b - target.a;
      const ls = s.b - s.a;
      target.c = (target.c * lm + s.c * ls) / (lm + ls || 1);
      target.t = Math.max(target.t, s.t);
      target.a = Math.min(target.a, s.a);
      target.b = Math.max(target.b, s.b);
    } else {
      merged.push({ ...s });
    }
  }
  return merged;
}

/**
 * Band extents run to the outer edge of perpendicular walls. Pull each end
 * onto the centerline of the perpendicular wall it lands in, so corners meet
 * cleanly with no overshoot or gap.
 */
function snapEndpoints(segs: Seg[], perpendicular: Seg[]) {
  for (const s of segs) {
    for (const end of ["a", "b"] as const) {
      const p = s[end];
      let best: number | null = null;
      let bestD = Infinity;
      for (const q of perpendicular) {
        const reach = q.t / 2 + s.t / 2 + 3;
        if (s.c < q.a - reach || s.c > q.b + reach) continue;
        const d = Math.abs(p - q.c);
        if (d <= reach && d < bestD) {
          bestD = d;
          best = q.c;
        }
      }
      if (best !== null) s[end] = best;
    }
    if (s.a > s.b) [s.a, s.b] = [s.b, s.a];
  }
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)];
}

function weightedPercentile(items: { v: number; w: number }[], p: number): number {
  if (!items.length) return 0;
  const sorted = [...items].sort((a, b) => a.v - b.v);
  const total = sorted.reduce((a, b) => a + b.w, 0);
  let acc = 0;
  for (const it of sorted) {
    acc += it.w;
    if (acc >= total * p) return it.v;
  }
  return sorted[sorted.length - 1].v;
}
