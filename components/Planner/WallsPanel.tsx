"use client";

import { Eraser, MousePointer2, PenLine, Redo2, Trash2, Undo2, Magnet } from "lucide-react";
import type { Wall, WallMaterial, WallTool, WifiBand } from "@/types";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { WALL_MATERIALS } from "@/utils/constants";
import { wallLength } from "@/lib/geometry";
import { formatLength, type LengthUnit } from "@/lib/units";
import { MaterialGrid } from "./MaterialPicker";

const TOOLS: { id: WallTool; label: string; key: string; icon: typeof PenLine; help: string }[] = [
  { id: "draw", label: "Draw", key: "D", icon: PenLine, help: "Click and drag to add a wall. Hold Shift to draw freely." },
  { id: "select", label: "Select", key: "V", icon: MousePointer2, help: "Click a wall to change its material or delete it." },
  { id: "erase", label: "Erase", key: "E", icon: Eraser, help: "Click or drag across walls to remove them." },
];

interface WallsPanelProps {
  tool: WallTool;
  onToolChange: (t: WallTool) => void;
  material: WallMaterial;
  onMaterialChange: (m: WallMaterial) => void;
  band: WifiBand;
  snapping: boolean;
  onSnappingChange: (v: boolean) => void;
  selectedWall: Wall | null;
  metersPerUnit: number;
  unit: LengthUnit;
  onDeleteSelected: () => void;
  onApplyMaterialToAll: () => void;
  wallCount: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
}

export function WallsPanel(p: WallsPanelProps) {
  const activeTool = TOOLS.find((t) => t.id === p.tool)!;
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-semibold">Review the walls</h2>
        <p className="mt-1 text-sm text-neutral-600">
          Walls block Wi-Fi, so it helps to get them roughly right. Doors and open archways can stay as gaps.
        </p>
      </div>

      <div className="space-y-2">
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-neutral-100 p-1" role="radiogroup" aria-label="Tool">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={p.tool === t.id}
              onClick={() => p.onToolChange(t.id)}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-md py-1.5 text-sm font-medium transition",
                p.tool === t.id ? "bg-white text-neutral-900 shadow-sm" : "text-neutral-600 hover:text-neutral-900"
              )}
            >
              <t.icon className="size-4" />
              {t.label}
              <kbd className="hidden rounded border bg-neutral-50 px-1 text-[10px] font-normal text-neutral-500 lg:inline">
                {t.key}
              </kbd>
            </button>
          ))}
        </div>
        <p className="text-xs text-neutral-500">{activeTool.help}</p>
      </div>

      {p.selectedWall && p.tool === "select" ? (
        <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Selected wall</p>
              <p className="text-xs text-neutral-600">
                {WALL_MATERIALS[p.selectedWall.material].label} ·{" "}
                {formatLength(wallLength(p.selectedWall) * p.metersPerUnit, p.unit)} long
              </p>
            </div>
            <Button variant="outline" size="sm" className="text-red-700" onClick={p.onDeleteSelected}>
              <Trash2 /> Delete
            </Button>
          </div>
          <MaterialGrid value={p.selectedWall.material} onChange={p.onMaterialChange} band={p.band} />
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-medium text-neutral-700">Wall type for new walls</Label>
            {p.wallCount > 0 && (
              <button type="button" onClick={p.onApplyMaterialToAll} className="text-xs text-primary hover:underline">
                Apply to all walls
              </button>
            )}
          </div>
          <MaterialGrid value={p.material} onChange={p.onMaterialChange} band={p.band} />
          <p className="text-[11px] text-neutral-500">Signal lost each time Wi-Fi passes through one wall.</p>
        </div>
      )}

      <div className="flex items-center justify-between rounded-lg border p-3">
        <Label htmlFor="snap" className="flex items-center gap-2 text-sm font-normal">
          <Magnet className="size-4 text-neutral-500" />
          Snap to corners & straight angles
        </Label>
        <Switch id="snap" checked={p.snapping} onCheckedChange={p.onSnappingChange} />
      </div>

      <div className="flex items-center gap-2">
        <IconButton label="Undo (⌘Z)" onClick={p.onUndo} disabled={!p.canUndo}>
          <Undo2 />
        </IconButton>
        <IconButton label="Redo (⇧⌘Z)" onClick={p.onRedo} disabled={!p.canRedo}>
          <Redo2 />
        </IconButton>
        <span className="flex-1 text-center text-xs text-neutral-500 tabular-nums">
          {p.wallCount} {p.wallCount === 1 ? "wall" : "walls"}
        </span>
        <Button variant="ghost" size="sm" className="text-red-700" disabled={!p.wallCount} onClick={p.onClear}>
          <Trash2 /> Clear all
        </Button>
      </div>
    </div>
  );
}

function IconButton({
  label,
  children,
  ...rest
}: { label: string; children: React.ReactNode } & React.ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="outline" size="icon" aria-label={label} {...rest}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
