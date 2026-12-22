import type { Position, ScaleReference, Segment, Wall, WallMaterial } from "@/types";
import { DEFAULT_PLAN_WIDTH_METERS, WORLD } from "@/utils/constants";

export const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export function wallsBounds(walls: Wall[]) {
  if (!walls.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const w of walls) {
    minX = Math.min(minX, w.x1, w.x2);
    maxX = Math.max(maxX, w.x1, w.x2);
    minY = Math.min(minY, w.y1, w.y2);
    maxY = Math.max(maxY, w.y1, w.y2);
  }
  return { minX, minY, maxX, maxY };
}

export function wallLength(w: Pick<Wall, "x1" | "y1" | "x2" | "y2">) {
  return Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
}

export function distanceToSegment(p: Position, w: Pick<Wall, "x1" | "y1" | "x2" | "y2">) {
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / len2)) : 0;
  return Math.hypot(p.x - (w.x1 + t * dx), p.y - (w.y1 + t * dy));
}

/** Snap to the nearest existing wall endpoint within `radius`, if any. */
export function snapToEndpoint(p: Position, walls: Wall[], radius: number): Position | null {
  let best: Position | null = null;
  let bestD = radius;
  for (const w of walls) {
    for (const q of [
      { x: w.x1, y: w.y1 },
      { x: w.x2, y: w.y2 },
    ]) {
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d <= bestD) {
        bestD = d;
        best = q;
      }
    }
  }
  return best;
}

/**
 * Snap p onto the nearest wall line within `radius`. If `from` is given, slide
 * along the direction from→p (so a measurement keeps its angle and stops
 * exactly where it hits the wall); otherwise drop perpendicular onto the wall.
 */
export function snapToWall(p: Position, walls: Wall[], radius: number, from?: Position): Position | null {
  let best: Position | null = null;
  let bestD = radius;
  for (const w of walls) {
    if (distanceToSegment(p, w) > radius) continue;
    const wx = w.x2 - w.x1;
    const wy = w.y2 - w.y1;
    const len2 = wx * wx + wy * wy;
    if (!len2) continue;
    let q: Position | null = null;
    if (from) {
      const dx = p.x - from.x;
      const dy = p.y - from.y;
      const denom = dx * wy - dy * wx;
      if (Math.abs(denom) > 1e-9) {
        const t = ((w.x1 - from.x) * wy - (w.y1 - from.y) * wx) / denom;
        const u = ((w.x1 - from.x) * dy - (w.y1 - from.y) * dx) / denom;
        if (u >= 0 && u <= 1 && t > 0) q = { x: from.x + t * dx, y: from.y + t * dy };
      }
    }
    if (!q) {
      const t = Math.max(0, Math.min(1, ((p.x - w.x1) * wx + (p.y - w.y1) * wy) / len2));
      q = { x: w.x1 + t * wx, y: w.y1 + t * wy };
    }
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

/** Meters per canvas unit from the user's A → B reference. */
export function scaleFromReference(ref: ScaleReference): number {
  return ref.meters / Math.max(1, wallLength(ref));
}

/** Fallback scale when none is set: assume the walls span a typical home width. */
export function estimateMetersPerUnit(walls: Wall[]): number {
  const b = wallsBounds(walls);
  const widthUnits = b && b.maxX - b.minX > 60 ? b.maxX - b.minX : WORLD.width;
  return DEFAULT_PLAN_WIDTH_METERS / widthUnits;
}

export function isSegment(v: unknown): v is Segment {
  const o = v as Record<string, unknown>;
  return !!o && ["x1", "y1", "x2", "y2"].every((k) => typeof o[k] === "number" && Number.isFinite(o[k]));
}

/** Snap the segment start→p to the nearest multiple of 45° when close to it. */
export function snapAngle(start: Position, p: Position, toleranceDeg = 7): Position {
  const dx = p.x - start.x;
  const dy = p.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return p;
  const angle = Math.atan2(dy, dx);
  const step = Math.PI / 4;
  const snapped = Math.round(angle / step) * step;
  if (Math.abs(snapped - angle) > (toleranceDeg * Math.PI) / 180) return p;
  return { x: start.x + Math.cos(snapped) * len, y: start.y + Math.sin(snapped) * len };
}

/** Scale for the sample: the left bedroom is 4 m wide. */
export const SAMPLE_SCALE: ScaleReference = { x1: 180, y1: 240, x2: 460, y2: 240, meters: 4 };

/** A small two-bedroom apartment so people can try the app without a plan. */
export function sampleLayout(): Wall[] {
  const segs: [number, number, number, number, WallMaterial][] = [
    // exterior shell
    [180, 120, 1020, 120, "brick"],
    [1020, 120, 1020, 600, "brick"],
    [1020, 600, 700, 600, "brick"],
    [560, 600, 180, 600, "brick"],
    [180, 600, 180, 120, "brick"],
    // bedroom 1 (top-left)
    [460, 120, 460, 260, "drywall"],
    [460, 320, 460, 360, "drywall"],
    [180, 360, 400, 360, "drywall"],
    // bathroom
    [460, 360, 460, 600, "drywall"],
    [180, 440, 240, 440, "drywall"],
    [300, 440, 460, 440, "drywall"],
    // bedroom 2 (top-right)
    [760, 120, 760, 250, "drywall"],
    [760, 310, 760, 360, "drywall"],
    [760, 360, 900, 360, "drywall"],
    [960, 360, 1020, 360, "drywall"],
    // kitchen (brick)
    [760, 440, 760, 600, "brick"],
    [760, 440, 820, 440, "brick"],
    // balcony glass
    [560, 600, 700, 600, "glass"],
  ];
  return segs.map(([x1, y1, x2, y2, material], i) => ({
    id: `sample-${i}`,
    x1,
    y1,
    x2,
    y2,
    material,
  }));
}
