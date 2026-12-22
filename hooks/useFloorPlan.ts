"use client";

import { useCallback, useEffect, useState } from "react";
import type { FloorPlan, Wall, WallMaterial } from "@/types";
import { DEFAULT_PLAN_WIDTH_METERS, STORAGE_KEYS, WALL_MATERIALS } from "@/utils/constants";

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

/** Load the saved plan, migrating walls saved by v1 of the app if present. */
function loadPlan(): FloorPlan {
  const fallback: FloorPlan = { walls: [], widthMeters: DEFAULT_PLAN_WIDTH_METERS };
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.plan);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        walls: Array.isArray(p.walls) ? p.walls.filter(isWall) : [],
        widthMeters:
          typeof p.widthMeters === "number" && p.widthMeters > 0 ? p.widthMeters : DEFAULT_PLAN_WIDTH_METERS,
      };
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
  const [widthMeters, setWidthMeters] = useState(initial.widthMeters);

  const walls = history.present;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.plan, JSON.stringify({ walls, widthMeters }));
    } catch {
      /* ignore */
    }
  }, [walls, widthMeters]);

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
    widthMeters,
    commit,
    replace,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    setWidthMeters,
  };
}
