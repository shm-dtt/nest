"use client";

import { useState } from "react";
import { Ruler } from "lucide-react";
import { Label } from "@/components/ui/label";

/** Real-world scale: how wide the drawn home is, in meters. */
export function HomeWidthInput({ value, onChange }: { value: number; onChange: (m: number) => void }) {
  const [text, setText] = useState(String(value));
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    setSynced(value);
    setText(String(value));
  }
  return (
    <div className="space-y-1.5">
      <Label htmlFor="home-width" className="flex items-center gap-1.5 text-xs font-medium text-neutral-700">
        <Ruler className="size-3.5" /> Home width (left wall to right wall)
      </Label>
      <div className="flex items-center gap-2">
        <input
          id="home-width"
          type="number"
          inputMode="decimal"
          min={3}
          max={200}
          step={0.5}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const n = parseFloat(e.target.value);
            if (Number.isFinite(n) && n >= 3 && n <= 200) onChange(n);
          }}
          className="h-8 w-24 rounded-md border bg-white px-2 text-sm tabular-nums shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
        <span className="text-sm text-neutral-600">meters</span>
      </div>
      <p className="text-[11px] text-neutral-500">Sets the scale for distances. A rough guess is fine.</p>
    </div>
  );
}
