"use client";

import type { WallMaterial, WifiBand } from "@/types";
import { MATERIAL_ORDER, WALL_MATERIALS } from "@/utils/constants";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

function Swatch({ material }: { material: WallMaterial }) {
  return (
    <span
      className="inline-block h-2 w-4 shrink-0 rounded-full"
      style={{ background: WALL_MATERIALS[material].color }}
      aria-hidden
    />
  );
}

/** Compact dropdown for picking a wall type. */
export function MaterialSelect({ value, onChange }: { value: WallMaterial; onChange: (m: WallMaterial) => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as WallMaterial)}>
      <SelectTrigger size="sm" className="w-full min-w-0 bg-white text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {MATERIAL_ORDER.map((m) => (
          <SelectItem key={m} value={m} className="text-xs" title={WALL_MATERIALS[m].description}>
            <Swatch material={m} /> {WALL_MATERIALS[m].label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Wall-type chips showing how much each one blocks Wi-Fi, plus what the chosen one means. */
export function MaterialGrid({
  value,
  onChange,
  band,
}: {
  value: WallMaterial;
  onChange: (m: WallMaterial) => void;
  band: WifiBand;
}) {
  return (
    <div className="space-y-2" role="radiogroup" aria-label="Wall type">
      <div className="grid grid-cols-3 gap-1.5">
        {MATERIAL_ORDER.map((m) => {
          const active = m === value;
          return (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={active}
              title={WALL_MATERIALS[m].description}
              onClick={() => onChange(m)}
              className={cn(
                "flex min-w-0 flex-col items-start gap-0.5 rounded-md border px-2 py-1.5 text-left transition",
                active ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-neutral-50"
              )}
            >
              <span className="flex w-full min-w-0 items-center gap-1.5 text-xs font-medium text-neutral-800">
                <Swatch material={m} />
                <span className="truncate">{WALL_MATERIALS[m].label}</span>
              </span>
              <span className="pl-[22px] text-[10px] tabular-nums text-neutral-500">−{WALL_MATERIALS[m].loss[band]} dB</span>
            </button>
          );
        })}
      </div>
      <p className="text-[11px] leading-snug text-neutral-500">
        <span className="font-medium text-neutral-700">{WALL_MATERIALS[value].label}:</span>{" "}
        {WALL_MATERIALS[value].description}. Loss shown for {band} GHz.
      </p>
    </div>
  );
}
