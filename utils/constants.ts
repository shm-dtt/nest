import type { WallMaterial, WifiBand } from "@/types";

/**
 * Logical size of the drawing surface ("world units"). The stage is scaled to
 * fit the screen, but every wall / device coordinate is stored in this space.
 */
export const WORLD = { width: 1200, height: 720 } as const;

export const WALL_STROKE = 6;

/** Assumed real-world width of a home when the user hasn't set a scale. */
export const DEFAULT_PLAN_WIDTH_METERS = 14;

/**
 * Wi-Fi loss (dB) for one wall crossed roughly head-on, per band.
 *
 * Each type is a complete wall as built. "Brick wall" is a typical ~10–12 cm
 * brick or block wall with cement plaster on both faces (plaster adds ~3 dB
 * over bare brick).
 *
 * Values sit between physics and field data:
 *  - ITU-R P.2040-3 material parameters through a multilayer transmission
 *    calculation (a floor: dry material, straight on): stud drywall ≈3/3,
 *    plastered half brick ≈7/7.
 *  - Measurements and planning guides: NIST IR 6055 (brick 6/15), Huawei WLAN
 *    planning guide (12 cm brick 10/15, glass 4/7), OSTI industrial Wi-Fi
 *    table (drywall 3–4/3–5, wood door 3–4/6–7, clear glass 2–3/6–8) and
 *    common survey-tool defaults (drywall 3/4, wood 4/6, metal wall 25/30).
 *
 * Real walls vary by ±5 dB or more, so the map is a comparison, not a measurement.
 */
export const WALL_MATERIALS: Record<
  WallMaterial,
  { label: string; description: string; color: string; loss: Record<WifiBand, number> }
> = {
  brick: {
    label: "Brick wall",
    description: "Brick or block with plaster, the usual wall in most homes",
    color: "#b4533e",
    loss: { "2.4": 9, "5": 13 },
  },
  drywall: { label: "Drywall", description: "Stud wall with plasterboard on both sides", color: "#94a3b8", loss: { "2.4": 3, "5": 4 } },
  wood: { label: "Wood", description: "Wooden wall, panelling or a solid door", color: "#b07b4a", loss: { "2.4": 4, "5": 6 } },
  glass: { label: "Glass", description: "Window or glass door", color: "#5fb3e0", loss: { "2.4": 3, "5": 6 } },
  metal: { label: "Metal", description: "Metal door, lift shaft, large appliance or cabinet", color: "#1e293b", loss: { "2.4": 25, "5": 30 } },
};

export const MATERIAL_ORDER: WallMaterial[] = ["brick", "drywall", "wood", "glass", "metal"];

/** Wall types from earlier versions, mapped to the closest current one. */
export const LEGACY_MATERIALS: Record<string, WallMaterial> = {
  brick_half: "brick",
  concrete: "brick",
  mesh: "brick",
  lath: "drywall",
  glass_coated: "glass",
};

/**
 * Typical inner wall for the visitor's region: stud drywall in North America,
 * plastered brick/block almost everywhere else.
 */
export function defaultInteriorMaterial(): WallMaterial {
  const lang = typeof navigator !== "undefined" ? navigator.language : "";
  return /^en-(US|CA)$|^fr-CA$/i.test(lang) ? "drywall" : "brick";
}

/**
 * Log-distance path-loss model parameters.
 * RSSI(d) = RSSI_1M - 10 * n * log10(d) - Σ wall losses
 */
export const RADIO: Record<WifiBand, { rssiAt1m: number; exponent: number }> = {
  "2.4": { rssiAt1m: -30, exponent: 2.4 },
  "5": { rssiAt1m: -36, exponent: 2.6 },
};

/** An extender rebroadcasts at full power only if its link to the router is at least this strong. */
export const EXTENDER_GOOD_BACKHAUL = -65;
/** Below this, an extender can't hold a link and contributes nothing. */
export const EXTENDER_MIN_BACKHAUL = -82;

/**
 * Signal quality bands (dBm). Single source of truth for the heatmap colors,
 * legend and coverage stats. Ordered best → worst. These carry good/bad
 * meaning, so they use a fixed status palette and are always shown with an
 * icon + label (never color alone).
 */
export const SIGNAL_LEVELS = [
  { min: -60, key: "strong", label: "Strong", hint: "Streaming, video calls, gaming", color: "#0aac23" },
  { min: -70, key: "fair", label: "Fair", hint: "Browsing, music, email", color: "#fbb315" },
  { min: -80, key: "weak", label: "Weak", hint: "Slow, drops & buffering", color: "#f18a59" },
  { min: -Infinity, key: "dead", label: "Dead zone", hint: "Little or no connection", color: "#dc3c3d" },
] as const;

export type SignalLevel = (typeof SIGNAL_LEVELS)[number];

export function signalLevel(dbm: number): SignalLevel {
  return SIGNAL_LEVELS.find((l) => dbm >= l.min) ?? SIGNAL_LEVELS[SIGNAL_LEVELS.length - 1];
}

export const STORAGE_KEYS = {
  plan: "nest:plan:v2",
  devices: "nest:devices:v2",
  image: "nest:image:v2",
  band: "nest:band:v2",
  unit: "nest:unit:v1",
} as const;
