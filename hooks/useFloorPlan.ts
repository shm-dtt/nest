"use client";

import { useCallback, useEffect, useState } from "react";
import type { ScaleReference, Wall, WallMaterial } from "@/types";
import { DEFAULT_PLAN_WIDTH_METERS, LEGACY_MATERIALS, STORAGE_KEYS, WALL_MATERIALS } from "@/utils/constants";
import { isSegment, wallLength, wallsBounds } from "@/lib/geometry";

const HISTORY_LIMIT = 100;

interface History {
  past: Wall[][];
  present: Wall[];
  future: Wall[][];
}

function isWall(w: unknown): w is Wall {
  const o = w as Record<string, unknown>;
  return (
    !!o &&
    typeof o.id === "string" &&
    ["x1", "y1", "x2", "y2"].every((k) => typeof o[k] === "number" && Number.isFinite(o[k])) &&
    typeof o.material === "string" &&
    o.material in WALL_MATERIALS
  );
}

/** Map wall types from earlier versions onto the current ones so saved walls aren't dropped. */
function migrateMaterial(w: unknown): unknown {
  const o = w as Record<string, unknown> | null;
  if (o && typeof o.material === "string" && o.material in LEGACY_MATERIALS) {
    return { ...o, material: LEGACY_MATERIALS[o.material] };
  }
  return w;
}

function isScale(v: unknown): v is ScaleReference {
  const o = v as ScaleReference;
  return isSegment(o) && typeof o.meters === "number" && o.meters > 0 && wallLength(o) >= 1;
}

interface SavedPlan {
  walls: Wall[];
  scale: ScaleReference | null;
}

/** Load the saved plan, migrating older saves (v1 walls, v2 "home width") if present. */
function loadPlan(): SavedPlan {
  const fallback: SavedPlan = { walls: [], scale: null };
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.plan);
    if (raw) {
      const p = JSON.parse(raw);
      const walls: Wall[] = Array.isArray(p.walls) ? p.walls.map(migrateMaterial).filter(isWall) : [];
      let scale = isScale(p.scale) ? p.scale : null;
      // Early v2 stored a "home width" instead; keep it as a reference across the top of the walls.
      const b = wallsBounds(walls);
      if (!scale && b && typeof p.widthMeters === "number" && p.widthMeters > 0 && p.widthMeters !== DEFAULT_PLAN_WIDTH_METERS) {
        scale = { x1: b.minX, y1: b.minY, x2: b.maxX, y2: b.minY, meters: p.widthMeters };
      }
      return { walls, scale };
    }
    const legacy = localStorage.getItem("floorPlan");
    if (legacy) {
      const p = JSON.parse(legacy);
      const walls = (Array.isArray(p.walls) ? p.walls : [])
        .map((w: Record<string, unknown>) => ({
          id: String(w.id),
          x1: Number(w.x1),
          y1: Number(w.y1),
          x2: Number(w.x2),
          y2: Number(w.y2),
          material: (w.material as WallMaterial) ?? "drywall",
        }))
        .map(migrateMaterial)
        .filter(isWall);
      return { ...fallback, walls };
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

/** Floor plan state with undo/redo history, persisted to localStorage. */
export function useFloorPlan() {
  const [initial] = useState(loadPlan);
  const [history, setHistory] = useState<History>({ past: [], present: initial.walls, future: [] });
  const [scale, setScale] = useState<ScaleReference | null>(initial.scale);

  const walls = history.present;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.plan, JSON.stringify({ walls, scale }));
    } catch {
      /* ignore */
    }
  }, [walls, scale]);

  /** Record a new state in history (undoable). */
  const commit = useCallback((next: Wall[] | ((prev: Wall[]) => Wall[])) => {
    setHistory((h) => {
      const value = typeof next === "function" ? next(h.present) : next;
      if (value === h.present) return h;
      return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: value, future: [] };
    });
  }, []);

  /** Replace the current state without a new history entry (e.g. live re-detection while tuning). */
  const replace = useCallback((next: Wall[]) => {
    setHistory((h) => ({ ...h, present: next }));
  }, []);

  const undo = useCallback(() => {
    setHistory((h) =>
      h.past.length
        ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] }
        : h
    );
  }, []);

  const redo = useCallback(() => {
    setHistory((h) =>
      h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h
    );
  }, []);

  return {
    walls,
    scale,
    setScale,
    commit,
    replace,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  };
}
