"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle, Check, Pencil, Ruler, X } from "lucide-react";
import type { ScaleReference, Segment } from "@/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { wallLength } from "@/lib/geometry";
import { formatArea, formatLength, fromMeters, LENGTH_UNITS, toMeters, type LengthUnit } from "@/lib/units";

interface ScaleCardProps {
  scale: ScaleReference | null;
  unit: LengthUnit;
  onUnitChange: (u: LengthUnit) => void;
  /** Size of the drawn home in canvas units (walls bounding box), for the sanity check. */
  homeSize: { width: number; height: number } | null;
  metersPerUnit: number;
  measuring: boolean;
  line: Segment | null;
  onStart: () => void;
  onCancel: () => void;
  onApply: (meters: number) => void;
  onPreview: (meters: number | null) => void;
}

/**
 * Real-world scale. The user marks two points they know the distance between
 * (e.g. the walls of a room they've measured) and types that distance.
 */
export function ScaleCard(p: ScaleCardProps) {
  if (p.measuring) return <MeasureForm {...p} />;

  const size = p.homeSize
    ? formatArea(p.homeSize.width * p.metersPerUnit, p.homeSize.height * p.metersPerUnit, p.unit)
    : null;

  return (
    <div className={cn("space-y-2.5 rounded-lg border p-3", !p.scale && "border-amber-300 bg-amber-50/60")}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-medium">
          <Ruler className="size-4" /> Scale
        </h3>
        <UnitPicker unit={p.unit} onChange={p.onUnitChange} size="sm" />
      </div>
      {p.scale ? (
        <>
          <p className="text-xs text-neutral-600">
            <span className="font-medium text-neutral-900">A → B = {formatLength(p.scale.meters, p.unit)}</span>
            {size && <> · home is about {size}</>}
          </p>
          <Button variant="outline" size="sm" className="w-full" onClick={p.onStart}>
            <Pencil /> Change scale
          </Button>
        </>
      ) : (
        <>
          <p className="text-xs leading-snug text-amber-950">
            Not set yet, so distances are a guess{size && <> (assuming the home is about {size})</>}. Mark one
            distance you know and Wi-Fi range will be accurate.
          </p>
          <Button size="sm" className="w-full" onClick={p.onStart}>
            <Ruler /> Set scale
          </Button>
        </>
      )}
    </div>
  );
}

function MeasureForm(p: ScaleCardProps) {
  const prefill = p.scale ? fromMeters(p.scale.meters, p.unit) : { main: "", inches: "" };
  const [main, setMain] = useState(prefill.main);
  const [inches, setInches] = useState(prefill.inches);

  const metersFor = (unit: LengthUnit, m: string, i: string) => {
    const a = m.trim() === "" ? NaN : Number(m);
    const b = i.trim() === "" ? 0 : Number(i);
    if (unit === "ftin" && m.trim() === "" && i.trim() !== "") return Number.isFinite(b) && b > 0 ? toMeters(unit, 0, b) : null;
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < 0) return null;
    const v = toMeters(unit, a, b);
    return v > 0.05 ? v : null;
  };
  const meters = metersFor(p.unit, main, inches);

  const update = (unit: LengthUnit, m: string, i: string) => {
    setMain(m);
    setInches(i);
    p.onPreview(metersFor(unit, m, i));
  };

  const lineUnits = p.line ? wallLength(p.line) : 0;
  const hasLine = lineUnits >= 10;
  const mpu = meters && hasLine ? meters / lineUnits : null;
  const width = mpu && p.homeSize ? p.homeSize.width * mpu : null;
  const height = mpu && p.homeSize ? p.homeSize.height * mpu : null;
  const suspicious = width !== null && (width < 2.5 || width > 150);
  const canApply = hasLine && meters !== null;

  const inputClass =
    "h-9 w-0 min-w-0 flex-1 rounded-md border bg-white px-2.5 text-sm tabular-nums shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

  return (
    <form
      className="space-y-4 rounded-lg border-2 border-primary/40 bg-primary/[0.03] p-3"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          p.onCancel();
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (canApply) p.onApply(meters);
      }}
    >
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-medium">
          <Ruler className="size-4" /> Set the scale
        </h3>
        <Button type="button" variant="ghost" size="icon" className="size-7" onClick={p.onCancel} aria-label="Cancel">
          <X className="size-4" />
        </Button>
      </div>

      <StepRow n={1} done={hasLine} title="Mark two points on the plan">
        {hasLine
          ? "Drag A or B to adjust, or click elsewhere to start over."
          : "Click point A, then point B. For example, the two side walls of a room you've measured. They snap to walls."}
      </StepRow>

      <StepRow n={2} done={canApply} title="How far apart are they?">
        <div className="mt-2 space-y-2">
          <UnitPicker unit={p.unit} onChange={(u) => { p.onUnitChange(u); p.onPreview(metersFor(u, main, inches)); }} />
          <div className="flex items-center gap-2">
            <input
              aria-label={p.unit === "ftin" ? "Feet" : `Distance in ${LENGTH_UNITS.find((u) => u.id === p.unit)?.name}`}
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              autoFocus
              placeholder={p.unit === "m" ? "e.g. 3.5" : p.unit === "in" ? "e.g. 140" : "e.g. 12"}
              value={main}
              onChange={(e) => update(p.unit, e.target.value, inches)}
              className={inputClass}
            />
            <span className="w-5 text-sm text-neutral-600">{p.unit === "ftin" ? "ft" : p.unit}</span>
            {p.unit === "ftin" && (
              <>
                <input
                  aria-label="Inches"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  placeholder="0"
                  value={inches}
                  onChange={(e) => update(p.unit, main, e.target.value)}
                  className={inputClass}
                />
                <span className="w-5 text-sm text-neutral-600">in</span>
              </>
            )}
          </div>
        </div>
      </StepRow>

      {width !== null && height !== null && (
        <p
          className={cn(
            "flex gap-1.5 rounded-md px-2.5 py-2 text-xs",
            suspicious ? "bg-amber-50 text-amber-950" : "bg-neutral-100 text-neutral-700"
          )}
        >
          {suspicious && <AlertTriangle className="mt-px size-3.5 shrink-0" />}
          <span>
            That makes your home about <span className="font-medium">{formatArea(width, height, p.unit)}</span>.
            {suspicious && " That looks off. Check the distance and the unit."}
          </span>
        </p>
      )}

      <div className="flex gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={p.onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" className="flex-1" disabled={!canApply}>
          <Check /> Use this scale
        </Button>
      </div>
    </form>
  );
}

function StepRow({ n, done, title, children }: { n: number; done: boolean; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-2.5">
      <span
        className={cn(
          "flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
          done ? "bg-primary text-primary-foreground" : "border border-neutral-300 bg-white text-neutral-600"
        )}
      >
        {done ? <Check className="size-3" /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium leading-5">{title}</p>
        <div className="text-xs text-neutral-600">{children}</div>
      </div>
    </div>
  );
}

function UnitPicker({ unit, onChange, size }: { unit: LengthUnit; onChange: (u: LengthUnit) => void; size?: "sm" }) {
  return (
    <div
      role="radiogroup"
      aria-label="Length unit"
      className={cn("grid grid-cols-4 gap-0.5 rounded-md bg-neutral-100 p-0.5", size === "sm" && "w-44")}
    >
      {LENGTH_UNITS.map((u) => (
        <button
          key={u.id}
          type="button"
          role="radio"
          aria-checked={unit === u.id}
          title={u.name}
          onClick={() => onChange(u.id)}
          className={cn(
            "whitespace-nowrap rounded px-1.5 text-xs font-medium transition",
            size === "sm" ? "py-0.5" : "py-1",
            unit === u.id ? "bg-white text-neutral-900 shadow-sm" : "text-neutral-500 hover:text-neutral-900"
          )}
        >
          {u.label}
        </button>
      ))}
    </div>
  );
}
