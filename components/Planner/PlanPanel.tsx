"use client";

import { ImageUp, LayoutTemplate, PenLine, RotateCcw, Sparkles, Trash2, Loader2, Info } from "lucide-react";
import type { WallMaterial } from "@/types";
import type { DetectionOptions } from "@/lib/wallDetection";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import type { ReactNode } from "react";
import { MaterialSelect } from "./MaterialPicker";

export interface DetectionState {
  status: "idle" | "running" | "done" | "error";
  count: number;
  ms: number;
  error?: string;
}

interface PlanPanelProps {
  hasImage: boolean;
  wallCount: number;
  detection: DetectionState;
  options: DetectionOptions;
  thickMaterial: WallMaterial;
  thinMaterial: WallMaterial;
  /** The scale (A → B distance) card. */
  scaleCard: ReactNode;
  onUpload: () => void;
  onSample: () => void;
  onBlank: () => void;
  onRemoveImage: () => void;
  onOptionsChange: (o: DetectionOptions) => void;
  onMaterialsChange: (thick: WallMaterial, thin: WallMaterial) => void;
  onRedetect: () => void;
}

export function PlanPanel(p: PlanPanelProps) {
  if (!p.hasImage) {
    return (
      <div className="space-y-5">
        <Intro />
        <div className="space-y-2">
          <Button className="h-11 w-full justify-start gap-3" onClick={p.onUpload}>
            <ImageUp className="size-5" />
            <span className="flex flex-col items-start leading-tight">
              <span>Upload floor plan</span>
              <span className="text-[11px] font-normal opacity-80">Walls are detected automatically</span>
            </span>
          </Button>
          <Button variant="outline" className="h-11 w-full justify-start gap-3" onClick={p.onSample}>
            <LayoutTemplate className="size-5" />
            <span className="flex flex-col items-start leading-tight">
              <span>Try a sample apartment</span>
              <span className="text-[11px] font-normal text-neutral-500">See how it works in 5 seconds</span>
            </span>
          </Button>
          <Button variant="ghost" className="h-11 w-full justify-start gap-3" onClick={p.onBlank}>
            <PenLine className="size-5" />
            <span className="flex flex-col items-start leading-tight">
              <span>Draw it myself</span>
              <span className="text-[11px] font-normal text-neutral-500">Start from a blank canvas</span>
            </span>
          </Button>
        </div>
        <Tips />
        {p.wallCount > 0 && p.scaleCard}
      </div>
    );
  }

  const running = p.detection.status === "running";
  return (
    <div className="space-y-5">
      <DetectionSummary detection={p.detection} />

      {p.wallCount > 0 && p.scaleCard}

      <div className="space-y-4 rounded-lg border bg-neutral-50/60 p-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">Fine-tune detection</h3>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={running}
            onClick={() => p.onOptionsChange({ sensitivity: 50, detail: 50 })}
          >
            <RotateCcw className="size-3.5" /> Reset
          </Button>
        </div>
        <TuningSlider
          id="sensitivity"
          label="Line darkness"
          left="Only dark lines"
          right="Include faint lines"
          value={p.options.sensitivity}
          onChange={(v) => p.onOptionsChange({ ...p.options, sensitivity: v })}
        />
        <TuningSlider
          id="detail"
          label="Detail"
          left="Thick walls only"
          right="Keep thin lines"
          value={p.options.detail}
          onChange={(v) => p.onOptionsChange({ ...p.options, detail: v })}
        />
        <div className="space-y-2">
          <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2">
            <Label className="flex-col items-start gap-0 text-xs leading-tight text-neutral-600">
              Thick walls
              <span className="block text-[10px] text-neutral-400">usually outer</span>
            </Label>
            <MaterialSelect value={p.thickMaterial} onChange={(m) => p.onMaterialsChange(m, p.thinMaterial)} />
          </div>
          <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2">
            <Label className="flex-col items-start gap-0 text-xs leading-tight text-neutral-600">
              Thin walls
              <span className="block text-[10px] text-neutral-400">usually inner</span>
            </Label>
            <MaterialSelect value={p.thinMaterial} onChange={(m) => p.onMaterialsChange(p.thickMaterial, m)} />
          </div>
        </div>
        <p className="flex gap-1.5 text-[11px] leading-snug text-neutral-500">
          <Info className="mt-px size-3 shrink-0" />
          Changing these re-runs detection and replaces the current walls (you can undo).
        </p>
        <Button variant="outline" size="sm" className="w-full" disabled={running} onClick={p.onRedetect}>
          {running ? <Loader2 className="animate-spin" /> : <Sparkles />} Detect walls again
        </Button>
      </div>

      <div className="flex gap-2">
        <Button variant="outline" size="sm" className="flex-1" onClick={p.onUpload}>
          <ImageUp /> Replace image
        </Button>
        <Button variant="ghost" size="sm" className="text-neutral-600" onClick={p.onRemoveImage}>
          <Trash2 /> Remove
        </Button>
      </div>
    </div>
  );
}

function Intro() {
  return (
    <div>
      <h2 className="text-base font-semibold">Start with your floor plan</h2>
      <p className="mt-1 text-sm text-neutral-600">
        Upload a picture of your home&apos;s layout and Nest traces the walls for you. Then drag the router around
        to see where your Wi-Fi reaches.
      </p>
    </div>
  );
}

function Tips() {
  return (
    <div className="rounded-lg border border-dashed p-3 text-xs text-neutral-600">
      <p className="mb-1.5 font-medium text-neutral-800">For best results</p>
      <ul className="list-disc space-y-1 pl-4">
        <li>Use a top-down plan with dark walls on a light background — listing photos and screenshots work.</li>
        <li>Crop away logos, legends and anything outside the home.</li>
        <li>You can also drop or paste (⌘/Ctrl + V) an image onto the canvas.</li>
      </ul>
    </div>
  );
}

function DetectionSummary({ detection }: { detection: DetectionState }) {
  if (detection.status === "running")
    return (
      <div className="flex items-center gap-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
        <Loader2 className="size-4 animate-spin" /> Tracing walls…
      </div>
    );
  if (detection.status === "error")
    return <div className="rounded-lg bg-red-50 p-3 text-sm text-red-900">{detection.error}</div>;
  if (detection.status === "done")
    return (
      <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-950">
        <p className="flex items-center gap-2 font-medium">
          <Sparkles className="size-4" />
          {detection.count > 0 ? `Found ${detection.count} walls` : "No walls found"}
        </p>
        <p className="mt-1 text-xs text-emerald-900/80">
          {detection.count > 0
            ? "Check them against your plan. Fix anything off in the next step: add missing walls or erase extra ones."
            : "Try moving the sliders below toward “Include faint lines” and “Keep thin lines”, or draw the walls yourself."}
        </p>
      </div>
    );
  return null;
}

function TuningSlider({
  id,
  label,
  left,
  right,
  value,
  onChange,
}: {
  id: string;
  label: string;
  left: string;
  right: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-xs font-medium text-neutral-700">
        {label}
      </Label>
      <Slider id={id} min={0} max={100} step={1} value={[value]} onValueChange={([v]) => onChange(v)} />
      <div className="flex justify-between text-[11px] text-neutral-500">
        <span>{left}</span>
        <span>{right}</span>
      </div>
    </div>
  );
}
