export type DeviceType = "router" | "extender";

export type WallMaterial =
  | "drywall"
  | "wood"
  | "glass"
  | "brick"
  | "concrete"
  | "metal";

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

export interface FloorPlan {
  walls: Wall[];
  /** Real-world width (meters) of the bounding box of all walls. Used to convert canvas units to meters. */
  widthMeters: number;
}

/** Placement + appearance of the uploaded floor plan image, in world (canvas) units. */
export interface BackgroundImage {
  src: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
