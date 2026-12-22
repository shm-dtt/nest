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

/** Compact dropdown for picking a material. */
export function MaterialSelect({ value, onChange }: { value: WallMaterial; onChange: (m: WallMaterial) => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as WallMaterial)}>
      <SelectTrigger size="sm" className="w-full bg-white text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {MATERIAL_ORDER.map((m) => (
          <SelectItem key={m} value={m} className="text-xs">
            <Swatch material={m} /> {WALL_MATERIALS[m].label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Grid of material chips showing how much each one blocks Wi-Fi. */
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
    <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Wall material">
      {MATERIAL_ORDER.map((m) => {
        const active = m === value;
        return (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(m)}
            className={cn(
              "flex flex-col items-start gap-1 rounded-md border px-2 py-1.5 text-left transition",
              active ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-neutral-50"
            )}
          >
            <span className="flex items-center gap-1.5 text-xs font-medium text-neutral-800">
              <Swatch material={m} />
              {WALL_MATERIALS[m].label}
            </span>
            <span className="text-[10px] tabular-nums text-neutral-500">−{WALL_MATERIALS[m].loss[band]} dB</span>
          </button>
        );
      })}
    </div>
  );
}
