import type { WallMaterial, WifiBand } from "@/types";

/**
 * Logical size of the drawing surface ("world units"). The stage is scaled to
 * fit the screen, but every wall / device coordinate is stored in this space.
 */
export const WORLD = { width: 1200, height: 720 } as const;

export const WALL_STROKE = 6;

/** Default real-world width of a home when the user hasn't calibrated it. */
export const DEFAULT_PLAN_WIDTH_METERS = 14;

/**
 * Typical single-wall attenuation in dB, per band. Values are rough averages
 * from published indoor-propagation measurements; real walls vary a lot.
 */
export const WALL_MATERIALS: Record<
  WallMaterial,
  { label: string; color: string; loss: Record<WifiBand, number> }
> = {
  drywall: { label: "Drywall", color: "#94a3b8", loss: { "2.4": 3, "5": 4 } },
  wood: { label: "Wood", color: "#b07b4a", loss: { "2.4": 4, "5": 6 } },
  glass: { label: "Glass", color: "#5fb3e0", loss: { "2.4": 3, "5": 5 } },
  brick: { label: "Brick", color: "#b4533e", loss: { "2.4": 8, "5": 12 } },
  concrete: { label: "Concrete", color: "#475569", loss: { "2.4": 12, "5": 18 } },
  metal: { label: "Metal", color: "#1e293b", loss: { "2.4": 20, "5": 28 } },
};

export const MATERIAL_ORDER: WallMaterial[] = [
  "drywall",
  "wood",
  "glass",
  "brick",
  "concrete",
  "metal",
];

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
} as const;
