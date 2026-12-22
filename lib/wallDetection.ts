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
 *      Bands that turn out to be tilted (slanted walls, crooked scans) are
 *      rejected here and left for step 5.
 *   4. Merge collinear pieces, drop blobs, and snap endpoints onto the
 *      centerline of the perpendicular wall they touch so corners close.
 *   5. Slanted walls: erase the walls found so far, then fit straight lines at
 *      any angle to the remaining wall ink (RANSAC + least-squares refinement),
 *      split them at gaps (doorways), and join their ends to neighbouring walls
 *      at the exact line intersections.
 *   6. Classify thick (exterior) vs thin (interior) walls by splitting the
 *      thicknesses into two groups.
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
  /** How far (degrees) the band's ink deviates from the scan axis. Set by extractBands. */
  tilt?: number;
}

/** A wall at any angle, in working pixels. */
interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  t: number;
  /** Ink pixels per pixel of length (slanted candidates only). */
  density?: number;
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
  // A straight band's ink lines up with the scan axis. Slanted walls (and walls
  // on a crooked scan) shear across rows; leave those for the any-angle pass.
  const straight = (s: Seg) => (s.tilt ?? 0) <= Math.max(0.6, (Math.atan(2 / Math.max(1, s.b - s.a)) * 180) / Math.PI);
  const keep = (s: Seg) => straight(s) && s.t <= maxThickness && s.b - s.a >= Math.max(minLen, s.t * 2.5);
  const pairDist = Math.max(4, maxDim * 0.014);
  let hs = mergeCollinear(collapseDoubleLines(horizontal.filter(keep), pairDist), minT);
  let vs = mergeCollinear(collapseDoubleLines(vertical.filter(keep), pairDist), minT);
  snapEndpoints(hs, vs);
  snapEndpoints(vs, hs);
  // Slivers left after snapping are junction blobs (e.g. where a slanted wall
  // meets a thick one), not walls. Their ink goes to the slanted pass instead.
  hs = hs.filter((s) => s.b - s.a >= minLen);
  vs = vs.filter((s) => s.b - s.a >= minLen);

  const axisLines: Line[] = [
    ...hs.map((s) => ({ x1: s.a, y1: s.c, x2: s.b, y2: s.c, t: s.t })),
    ...vs.map((s) => ({ x1: s.c, y1: s.a, x2: s.c, y2: s.b, t: s.t })),
  ];

  // 5. Slanted walls from whatever wall ink is left.
  const residual = mask.slice();
  for (const s of hs) clearRect(residual, w, h, s.a - 2, s.c - s.t / 2 - 2, s.b + 2, s.c + s.t / 2 + 2);
  for (const s of vs) clearRect(residual, w, h, s.c - s.t / 2 - 2, s.a - 2, s.c + s.t / 2 + 2, s.b + 2);
  const typicalT = axisLines.length
    ? weightedPercentile(axisLines.map((l) => ({ v: l.t, w: lineLength(l) })), 0.9)
    : autoMin * 2;
  const minDensity = Math.max(1.6, minT * 0.6);
  const candidates = extractSlantedLines(residual, w, h, {
    minLen: Math.max(minLen, maxDim * 0.03),
    halfBand: Math.max(2, typicalT * 0.6, pairDist * 0.6),
    minDensity: 0.9,
    maxThickness,
  });
  // Pair up CAD-style double lines, then drop lone thin lines (door leaves, hatching).
  const slanted = pairParallel(candidates, pairDist * 1.2).filter((l) => (l.density ?? 0) >= minDensity);
  joinSlantedEnds(slanted, axisLines);

  // 6. Exterior walls are usually noticeably thicker than partitions.
  const all = [...axisLines, ...slanted].filter((l) => lineLength(l) >= 2);
  const thickCut = thicknessSplit(all.map((l) => ({ v: l.t, w: lineLength(l) })));

  return all.map((l) => ({
    x1: l.x1 / w,
    y1: l.y1 / h,
    x2: l.x2 / w,
    y2: l.y2 / h,
    thickness: Math.round(l.t * 10) / 10,
    isThick: thickCut !== null && l.t >= thickCut,
  }));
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
    out.push({ c: (b.start + end) / 2, a, b: bb, t: end - b.start + 1, tilt: bandTilt(b.start, b.as, b.bs) });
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

/**
 * Principal-axis angle (degrees from the scan axis) of the ink in a band,
 * computed from its runs: row `start + k` covers positions as[k]..bs[k].
 */
function bandTilt(start: number, as: number[], bs: number[]): number {
  let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
  for (let k = 0; k < as.length; k++) {
    const a = as[k];
    const b = bs[k];
    const r = start + k;
    const cnt = b - a + 1;
    const rowSx = (cnt * (a + b)) / 2;
    const rowSxx = (b * (b + 1) * (2 * b + 1) - (a - 1) * a * (2 * a - 1)) / 6;
    n += cnt;
    sx += rowSx;
    sxx += rowSxx;
    sy += cnt * r;
    syy += cnt * r * r;
    sxy += r * rowSx;
  }
  if (n < 2) return 0;
  const cxx = sxx / n - (sx / n) ** 2;
  const cyy = syy / n - (sy / n) ** 2;
  const cxy = sxy / n - (sx / n) * (sy / n);
  return Math.abs((0.5 * Math.atan2(2 * cxy, cxx - cyy) * 180) / Math.PI);
}

function clearRect(mask: Uint8Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number) {
  const xa = Math.max(0, Math.floor(x0));
  const xb = Math.min(w - 1, Math.ceil(x1));
  const ya = Math.max(0, Math.floor(y0));
  const yb = Math.min(h - 1, Math.ceil(y1));
  for (let y = ya; y <= yb; y++) mask.fill(0, y * w + xa, y * w + xb + 1);
}

function lineLength(l: Line) {
  return Math.hypot(l.x2 - l.x1, l.y2 - l.y1);
}

/** Small deterministic PRNG so detection gives the same result every run. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SlantOptions {
  /** Shortest wall worth keeping (px). */
  minLen: number;
  /** Half-width of the band a wall's ink must fall in (px). Wide enough to span a thick wall or a CAD double line. */
  halfBand: number;
  /** Minimum ink per unit length; rejects thin single lines like door leaves. */
  minDensity: number;
  maxThickness: number;
}

/**
 * Find straight walls at any angle in the leftover wall ink. Each connected
 * blob of ink may hold several walls (e.g. a bay window), so lines are pulled
 * out one at a time: RANSAC proposes the line with the most ink along it, a
 * least-squares fit centers it, and the supporting pixels are split at gaps
 * (doorways) into separate walls and removed before searching again.
 */
function extractSlantedLines(mask: Uint8Array, w: number, h: number, o: SlantOptions): Line[] {
  const out: Line[] = [];
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const minPixels = Math.max(12, o.minLen * o.minDensity * 0.8);
  const rand = mulberry32(0x5eed);

  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || seen[start]) continue;
    // Collect one 8-connected component.
    const px: number[] = [];
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top) {
      const i = stack[--top];
      px.push(i);
      const x = i % w;
      const y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (mask[j] && !seen[j]) {
            seen[j] = 1;
            stack[top++] = j;
          }
        }
      }
    }
    if (px.length < minPixels) continue;

    let xs = Float64Array.from(px, (i) => i % w);
    let ys = Float64Array.from(px, (i) => Math.floor(i / w));
    for (let found = 0; found < 40 && xs.length >= minPixels; found++) {
      const line = bestLine(xs, ys, o, rand);
      if (!line) break;
      const { walls, used } = line;
      out.push(...walls);
      // Remove the pixels this line explains and look for the next one.
      const nx: number[] = [];
      const ny: number[] = [];
      for (let k = 0; k < xs.length; k++) {
        if (used[k]) continue;
        nx.push(xs[k]);
        ny.push(ys[k]);
      }
      if (nx.length === xs.length) break;
      xs = Float64Array.from(nx);
      ys = Float64Array.from(ny);
    }
  }
  return out;
}

function bestLine(
  xs: Float64Array,
  ys: Float64Array,
  o: SlantOptions,
  rand: () => number
): { walls: Line[]; used: Uint8Array } | null {
  const n = xs.length;
  const stride = Math.max(1, Math.floor(n / 1500));
  const minPair = Math.max(o.minLen * 0.5, o.halfBand * 3);

  // 1. RANSAC: the line through two random ink pixels with the most ink near it.
  let best = { score: 0, px: 0, py: 0, ux: 1, uy: 0 };
  for (let iter = 0; iter < 300; iter++) {
    const i = Math.floor(rand() * n);
    const j = Math.floor(rand() * n);
    const dx = xs[j] - xs[i];
    const dy = ys[j] - ys[i];
    const len = Math.hypot(dx, dy);
    if (len < minPair) continue;
    const ux = dx / len;
    const uy = dy / len;
    let score = 0;
    for (let k = 0; k < n; k += stride) {
      if (Math.abs((xs[k] - xs[i]) * uy - (ys[k] - ys[i]) * ux) <= o.halfBand) score++;
    }
    if (score > best.score) best = { score, px: xs[i], py: ys[i], ux, uy };
  }
  if (best.score * stride < o.minLen * o.minDensity * 0.8) return null;

  // 2. Refine with a least-squares (principal axis) fit on the inliers, twice.
  let { px: cx, py: cy, ux, uy } = best;
  let inl: number[] = [];
  for (let pass = 0; pass < 3; pass++) {
    inl = [];
    for (let k = 0; k < n; k++) if (Math.abs((xs[k] - cx) * uy - (ys[k] - cy) * ux) <= o.halfBand) inl.push(k);
    if (inl.length < 2 || pass === 2) break;
    let mx = 0, my = 0;
    for (const k of inl) {
      mx += xs[k];
      my += ys[k];
    }
    mx /= inl.length;
    my /= inl.length;
    let sxx = 0, syy = 0, sxy = 0;
    for (const k of inl) {
      const ex = xs[k] - mx;
      const ey = ys[k] - my;
      sxx += ex * ex;
      syy += ey * ey;
      sxy += ex * ey;
    }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    cx = mx;
    cy = my;
    ux = Math.cos(ang);
    uy = Math.sin(ang);
  }
  // Snap near-axis lines exactly onto the axis.
  const deg = (Math.atan2(uy, ux) * 180) / Math.PI;
  const nearest = Math.round(deg / 90) * 90;
  if (Math.abs(deg - nearest) < 0.4) {
    ux = Math.cos((nearest * Math.PI) / 180);
    uy = Math.sin((nearest * Math.PI) / 180);
  }

  // 3. Split the supporting ink into continuous runs along the line.
  const used = new Uint8Array(n);
  const proj = inl.map((k) => ({ k, t: (xs[k] - cx) * ux + (ys[k] - cy) * uy, d: (xs[k] - cx) * uy - (ys[k] - cy) * ux }));
  proj.sort((p, q) => p.t - q.t);
  const gapTol = Math.max(3, o.halfBand);
  const walls: Line[] = [];
  let runStart = 0;
  for (let i = 1; i <= proj.length; i++) {
    if (i < proj.length && proj[i].t - proj[i - 1].t <= gapTol) continue;
    const run = proj.slice(runStart, i);
    runStart = i;
    const t0 = run[0].t;
    const t1 = run[run.length - 1].t;
    const len = t1 - t0;
    for (const p of run) used[p.k] = 1;
    if (len < o.minLen || run.length / Math.max(1, len) < o.minDensity) continue;
    const ds = run.map((p) => p.d).sort((a, b) => a - b);
    const thick = ds[Math.floor(ds.length * 0.95)] - ds[Math.floor(ds.length * 0.05)] + 1;
    if (thick > o.maxThickness || len < thick * 2.5) continue;
    const off = (ds[Math.floor(ds.length * 0.95)] + ds[Math.floor(ds.length * 0.05)]) / 2;
    const bx = cx + uy * off;
    const by = cy - ux * off;
    walls.push({
      x1: bx + ux * t0,
      y1: by + uy * t0,
      x2: bx + ux * t1,
      y2: by + uy * t1,
      t: thick,
      density: run.length / Math.max(1, len),
    });
  }
  return { walls, used };
}

/** Merge pairs of parallel, overlapping lines a few pixels apart (the two faces of a CAD wall). */
function pairParallel(lines: Line[], maxGap: number): Line[] {
  const used = new Uint8Array(lines.length);
  const out: Line[] = [];
  const sorted = [...lines].sort((a, b) => lineLength(b) - lineLength(a));
  for (let i = 0; i < sorted.length; i++) {
    if (used[i]) continue;
    const a = sorted[i];
    const la = lineLength(a);
    const ux = (a.x2 - a.x1) / la;
    const uy = (a.y2 - a.y1) / la;
    let merged: Line | null = null;
    for (let j = i + 1; j < sorted.length && !merged; j++) {
      if (used[j]) continue;
      const b = sorted[j];
      const lb = lineLength(b);
      const cos = Math.abs(((b.x2 - b.x1) * ux + (b.y2 - b.y1) * uy) / lb);
      if (cos < 0.9986) continue; // > 3° apart
      const midX = (b.x1 + b.x2) / 2;
      const midY = (b.y1 + b.y2) / 2;
      const gap = Math.abs((midX - a.x1) * uy - (midY - a.y1) * ux);
      if (gap > maxGap || gap < (a.t + b.t) / 2) continue;
      // Overlap along a's direction.
      const tb1 = (b.x1 - a.x1) * ux + (b.y1 - a.y1) * uy;
      const tb2 = (b.x2 - a.x1) * ux + (b.y2 - a.y1) * uy;
      const lo = Math.max(0, Math.min(tb1, tb2));
      const hi = Math.min(la, Math.max(tb1, tb2));
      if (hi - lo < Math.min(la, lb) * 0.7) continue;
      // Middle line, spanning both.
      const side = (midX - a.x1) * uy - (midY - a.y1) * ux;
      const ox = (uy * side) / 2;
      const oy = (-ux * side) / 2;
      const t0 = Math.min(0, tb1, tb2);
      const t1 = Math.max(la, tb1, tb2);
      merged = {
        x1: a.x1 + ox + ux * t0,
        y1: a.y1 + oy + uy * t0,
        x2: a.x1 + ox + ux * t1,
        y2: a.y1 + oy + uy * t1,
        t: gap + (a.t + b.t) / 2,
        density: (a.density ?? 0) + (b.density ?? 0),
      };
      used[j] = 1;
    }
    out.push(merged ?? a);
  }
  return out;
}

function intersect(a: Line, b: Line): { x: number; y: number; ua: number; ub: number } | null {
  const ax = a.x2 - a.x1;
  const ay = a.y2 - a.y1;
  const bx = b.x2 - b.x1;
  const by = b.y2 - b.y1;
  const denom = ax * by - ay * bx;
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  // Ignore near-parallel pairs (< ~10°).
  if (!la || !lb || Math.abs(denom) / (la * lb) < 0.17) return null;
  const ua = ((b.x1 - a.x1) * by - (b.y1 - a.y1) * bx) / denom;
  const ub = ((b.x1 - a.x1) * ay - (b.y1 - a.y1) * ax) / denom;
  return { x: a.x1 + ua * ax, y: a.y1 + ua * ay, ua, ub };
}

/**
 * Close the gaps where slanted walls meet other walls: move each slanted end
 * to the exact intersection with the wall it runs into. If that point is at
 * the other wall's end too (an L-corner), move that end as well.
 */
function joinSlantedEnds(slanted: Line[], axis: Line[]) {
  const others = [...axis, ...slanted];
  for (const s of slanted) {
    for (const end of [1, 2] as const) {
      const ex = end === 1 ? s.x1 : s.x2;
      const ey = end === 1 ? s.y1 : s.y2;
      let best: { x: number; y: number; o: Line; oEnd: 0 | 1 | 2 } | null = null;
      let bestD = Infinity;
      for (const o of others) {
        if (o === s) continue;
        const reach = Math.max(s.t, o.t) + 8;
        const X = intersect(s, o);
        if (!X) continue;
        const d = Math.hypot(X.x - ex, X.y - ey);
        if (d > reach || d >= bestD) continue;
        const lo = lineLength(o);
        const slack = reach / lo;
        if (X.ub < -slack || X.ub > 1 + slack) continue;
        // Is the junction at one of the other wall's ends (a corner) or along its body (a T)?
        const oEnd = Math.hypot(X.x - o.x1, X.y - o.y1) <= reach ? 1 : Math.hypot(X.x - o.x2, X.y - o.y2) <= reach ? 2 : 0;
        bestD = d;
        best = { x: X.x, y: X.y, o, oEnd };
      }
      if (!best) continue;
      setEnd(s, end, best.x, best.y);
      if (best.oEnd) setEnd(best.o, best.oEnd, best.x, best.y);
    }
  }
}

function setEnd(l: Line, end: 1 | 2, x: number, y: number) {
  if (end === 1) {
    l.x1 = x;
    l.y1 = y;
  } else {
    l.x2 = x;
    l.y2 = y;
  }
}

/**
 * Split wall thicknesses into two groups (length-weighted Otsu). Returns the
 * cut-off for "thick" walls, or null if the walls are all about as thick.
 */
function thicknessSplit(items: { v: number; w: number }[]): number | null {
  if (items.length < 2) return null;
  const sorted = [...items].sort((a, b) => a.v - b.v);
  const total = sorted.reduce((a, b) => a + b.w, 0);
  const sum = sorted.reduce((a, b) => a + b.v * b.w, 0);
  let wB = 0;
  let sB = 0;
  let best = 0;
  let cut: number | null = null;
  for (let i = 0; i < sorted.length - 1; i++) {
    wB += sorted[i].w;
    sB += sorted[i].v * sorted[i].w;
    if (sorted[i + 1].v === sorted[i].v) continue;
    const wF = total - wB;
    const mB = sB / wB;
    const mF = (sum - sB) / wF;
    const between = wB * wF * (mF - mB) ** 2;
    // Only a real split counts: the thick group must be clearly thicker.
    if (between > best && mF >= mB * 1.35 && mF - mB >= 2) {
      best = between;
      cut = (sorted[i].v + sorted[i + 1].v) / 2;
    }
  }
  return cut;
}
