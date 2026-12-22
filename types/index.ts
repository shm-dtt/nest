export type DeviceType = "router" | "extender";

/**
 * Wall types are whole walls as built, not raw materials: "brick" means a
 * plastered brick/block wall, because a wall's Wi-Fi loss is the sum of its layers.
 */
export type WallMaterial = "brick" | "drywall" | "wood" | "glass" | "metal";

export type WifiBand = "2.4" | "5";

/** The three steps of the app: get a plan in, fix the walls, then simulate. */
export type Step = "plan" | "walls" | "wifi";

/** Active tool while editing walls. */
export type WallTool = "draw" | "select" | "erase";

export interface Position {
  x: number;
  y: number;
}

export interface NetworkDevice {
  id: string;
  x: number;
  y: number;
  type: DeviceType;
}

export interface Wall {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  material: WallMaterial;
}

/** A straight line between two points, in world (canvas) units. */
export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * The user's scale reference: two points A → B on the plan and the real
 * distance between them. Everything metric is derived from this.
 */
export interface ScaleReference extends Segment {
  meters: number;
}

/** What the signal engine needs: the walls plus how many meters one canvas unit is. */
export interface FloorPlan {
  walls: Wall[];
  metersPerUnit: number;
}

/** Placement + appearance of the uploaded floor plan image, in world (canvas) units. */
export interface BackgroundImage {
  src: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
