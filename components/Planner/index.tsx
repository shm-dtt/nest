"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Eye, EyeOff, ImageUp, LayoutTemplate, PenLine, Upload } from "lucide-react";
import type {
  BackgroundImage,
  NetworkDevice,
  Position,
  ScaleReference,
  Segment,
  Step,
  Wall,
  WallMaterial,
  WallTool,
  WifiBand,
} from "@/types";
import { defaultInteriorMaterial, SIGNAL_LEVELS, STORAGE_KEYS, WORLD } from "@/utils/constants";
import { useFloorPlan } from "@/hooks/useFloorPlan";
import { usePersistentState } from "@/hooks/usePersistentState";
import { useHtmlImage } from "@/hooks/useHtmlImage";
import {
  estimateMetersPerUnit,
  SAMPLE_SCALE,
  sampleLayout,
  scaleFromReference,
  uid,
  wallLength,
  wallsBounds,
} from "@/lib/geometry";
import { defaultLengthUnit, isLengthUnit, type LengthUnit } from "@/lib/units";
import { prepareFloorPlanImage } from "@/lib/image";
import { renderHeatmap } from "@/lib/heatmapImage";
import { DEFAULT_DETECTION, detectWalls, type DetectionOptions } from "@/lib/wallDetection";
import {
  bestRssi,
  computeCoverage,
  computeGrid,
  computeHeatmap,
  createContext,
  findBestSpot,
  isInside,
  resolveSources,
} from "@/lib/signal";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import PlanCanvas from "./PlanCanvas";
import { Stepper, STEPS } from "./Stepper";
import { PlanPanel, type DetectionState } from "./PlanPanel";
import { WallsPanel } from "./WallsPanel";
import { WifiPanel, type OptimizeTarget } from "./WifiPanel";
import { SignalIcon } from "./SignalIcon";
import { ScaleCard } from "./ScaleCard";

const center = (): NetworkDevice[] => [
  { id: "router", type: "router", x: WORLD.width / 2, y: WORLD.height / 2 },
];

const isDevices = (v: unknown): v is NetworkDevice[] =>
  Array.isArray(v) &&
  v.some((d) => d?.type === "router") &&
  v.every((d) => typeof d?.id === "string" && Number.isFinite(d?.x) && Number.isFinite(d?.y));
const isBand = (v: unknown): v is WifiBand => v === "2.4" || v === "5";
const isImage = (v: unknown): v is BackgroundImage | null =>
  v === null || (typeof (v as BackgroundImage)?.src === "string" && Number.isFinite((v as BackgroundImage).width));

const pct = (v: number) => `${Math.round(v * 100)}%`;

export default function Planner() {
  const fp = useFloorPlan();
  // Meters per canvas unit: from the user's A → B reference, or a rough guess until they set one.
  const mpu = fp.scale ? scaleFromReference(fp.scale) : estimateMetersPerUnit(fp.walls);
  const plan = useMemo(() => ({ walls: fp.walls, metersPerUnit: mpu }), [fp.walls, mpu]);
  const [unit, setUnit] = usePersistentState<LengthUnit>(STORAGE_KEYS.unit, defaultLengthUnit, isLengthUnit);
  const [measure, setMeasure] = useState<{ line: Segment | null } | null>(null);
  const [measureMeters, setMeasureMeters] = useState<number | null>(null);

  const [image, setImage] = usePersistentState<BackgroundImage | null>(STORAGE_KEYS.image, null, isImage);
  const imageElement = useHtmlImage(image?.src);
  const [showImage, setShowImage] = useState(true);
  const [imageOpacity, setImageOpacity] = useState(0.55);

  const [devices, setDevices] = usePersistentState<NetworkDevice[]>(STORAGE_KEYS.devices, center, isDevices);
  const [band, setBand] = usePersistentState<WifiBand>(STORAGE_KEYS.band, "2.4", isBand);

  const [step, setStep] = useState<Step>(() => (fp.walls.length ? "wifi" : "plan"));
  const [tool, setTool] = useState<WallTool>("draw");
  const [material, setMaterial] = useState<WallMaterial>(defaultInteriorMaterial);
  const [snapping, setSnapping] = useState(true);
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null);

  const [detectOptions, setDetectOptions] = useState<DetectionOptions>(DEFAULT_DETECTION);
  const [detection, setDetection] = useState<DetectionState>({ status: "idle", count: 0, ms: 0 });
  const [thickMaterial, setThickMaterial] = useState<WallMaterial>("brick");
  const [thinMaterial, setThinMaterial] = useState<WallMaterial>(defaultInteriorMaterial);

  const [placingExtender, setPlacingExtender] = useState(false);
  const [optimizing, setOptimizing] = useState<{ target: OptimizeTarget; progress: number } | null>(null);
  const [lastResult, setLastResult] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasSectionRef = useRef<HTMLElement>(null);

  /* ---------------------------------------------------------------- walls */

  // Consecutive re-detections while tuning sliders collapse into one undo step.
  const lastChangeWasDetection = useRef(false);
  const commitWalls = useCallback(
    (next: Wall[] | ((prev: Wall[]) => Wall[])) => {
      lastChangeWasDetection.current = false;
      fp.commit(next);
    },
    [fp]
  );

  const selectedWall = fp.walls.find((w) => w.id === selectedWallId) ?? null;

  /* ---------------------------------------------------------------- scale */

  const startMeasure = () => {
    setPlacingExtender(false);
    setSelectedWallId(null);
    setMeasure({ line: fp.scale ? { x1: fp.scale.x1, y1: fp.scale.y1, x2: fp.scale.x2, y2: fp.scale.y2 } : null });
    setMeasureMeters(fp.scale?.meters ?? null);
    // On phones the canvas sits above the panel; bring it into view to mark A and B.
    canvasSectionRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  const cancelMeasure = () => {
    setMeasure(null);
    setMeasureMeters(null);
  };
  const applyScale = (meters: number) => {
    if (!measure?.line) return;
    const ref: ScaleReference = { ...measure.line, meters };
    fp.setScale(ref);
    cancelMeasure();
  };
  const bounds = wallsBounds(fp.walls);
  const homeSize = bounds ? { width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY } : null;
  const scaleCard = (
    <ScaleCard
      scale={fp.scale}
      unit={unit}
      onUnitChange={setUnit}
      homeSize={homeSize}
      metersPerUnit={mpu}
      measuring={measure !== null}
      line={measure?.line ?? null}
      onStart={startMeasure}
      onCancel={cancelMeasure}
      onApply={applyScale}
      onPreview={setMeasureMeters}
    />
  );

  /* ------------------------------------------------------------ detection */

  const detectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runDetection = useCallback(
    (
      img: HTMLImageElement,
      placement: BackgroundImage,
      opts: DetectionOptions,
      thick: WallMaterial,
      thin: WallMaterial,
      delay = 30
    ) => {
      if (detectTimer.current) clearTimeout(detectTimer.current);
      setDetection((d) => ({ ...d, status: "running" }));
      // Defer so the "Tracing walls…" state paints before the CPU work.
      detectTimer.current = setTimeout(() => {
        try {
          const result = detectWalls(img, opts);
          const walls: Wall[] = result.walls
            .map((d) => ({
              id: uid("wall"),
              x1: placement.x + d.x1 * placement.width,
              y1: placement.y + d.y1 * placement.height,
              x2: placement.x + d.x2 * placement.width,
              y2: placement.y + d.y2 * placement.height,
              material: d.isThick ? thick : thin,
            }))
            .filter((w) => wallLength(w) >= 8);
          if (lastChangeWasDetection.current) fp.replace(walls);
          else fp.commit(walls);
          lastChangeWasDetection.current = true;
          setSelectedWallId(null);
          setDetection({ status: "done", count: walls.length, ms: result.ms });
        } catch (err) {
          console.error(err);
          setDetection({ status: "error", count: 0, ms: 0, error: "Wall detection failed on this image." });
        }
      }, delay);
    },
    [fp]
  );

  const handleFile = useCallback(
    async (file: File | undefined | null) => {
      if (!file) return;
      setStep("plan");
      setDetection({ status: "running", count: 0, ms: 0 });
      try {
        const { image: placed, element } = await prepareFloorPlanImage(file);
        setImage(placed);
        setShowImage(true);
        // A new image means a new layout and size: the old scale no longer applies.
        fp.setScale(null);
        setMeasure(null);
        setDevices([
          { id: "router", type: "router", x: placed.x + placed.width / 2, y: placed.y + placed.height / 2 },
        ]);
        setLastResult(null);
        lastChangeWasDetection.current = false;
        runDetection(element, placed, detectOptions, thickMaterial, thinMaterial);
      } catch (err) {
        setDetection({
          status: "error",
          count: 0,
          ms: 0,
          error: err instanceof Error ? err.message : "Couldn't load that image.",
        });
      }
    },
    [detectOptions, fp, runDetection, setDevices, setImage, thickMaterial, thinMaterial]
  );

  const redetect = (opts = detectOptions, thick = thickMaterial, thin = thinMaterial, delay = 30) => {
    if (image && imageElement) runDetection(imageElement, image, opts, thick, thin, delay);
  };

  // Paste an image from the clipboard anywhere on the page.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
      if (file) {
        e.preventDefault();
        handleFile(file);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [handleFile]);

  /* ----------------------------------------------------------- simulation */

  const inWifi = step === "wifi";
  const grid = useMemo(() => (inWifi ? computeGrid(plan) : null), [inWifi, plan]);
  const signalCtx = useMemo(() => createContext(plan, band), [plan, band]);
  const resolved = useMemo(() => resolveSources(signalCtx, devices), [signalCtx, devices]);
  const heatValues = useMemo(
    () => (grid ? computeHeatmap(signalCtx, resolved.sources, grid) : null),
    [grid, signalCtx, resolved]
  );
  const coverage = useMemo(() => (heatValues ? computeCoverage(heatValues) : null), [heatValues]);
  const heatmap = useMemo(
    () =>
      heatValues && grid
        ? { canvas: renderHeatmap(heatValues, grid), width: grid.cols * grid.cell, height: grid.rows * grid.cell }
        : null,
    [heatValues, grid]
  );

  const readSignal = useCallback(
    (p: Position) => (grid && isInside(grid, p.x, p.y) ? bestRssi(signalCtx, resolved.sources, p.x, p.y) : null),
    [grid, signalCtx, resolved]
  );

  const optimize = async (target: OptimizeTarget) => {
    const router = devices.find((d) => d.type === "router");
    if (!router || !grid) return;
    setPlacingExtender(false);
    setLastResult(null);
    setOptimizing({ target, progress: 0 });
    const moving =
      target === "router"
        ? { id: router.id, type: "router" as const }
        : { id: uid("extender"), type: "extender" as const };
    const best = await findBestSpot(plan, band, devices, moving, (progress) => setOptimizing({ target, progress }));
    setOptimizing(null);
    if (!best) return;
    const next: NetworkDevice[] =
      target === "router"
        ? devices.map((d) => (d.id === router.id ? { ...d, x: best.x, y: best.y } : d))
        : [...devices, { ...moving, x: best.x, y: best.y }];
    const before = coverage?.shares[0] ?? 0;
    const after = computeCoverage(computeHeatmap(signalCtx, resolveSources(signalCtx, next).sources, grid)).shares[0];
    setDevices(next);
    const what = target === "router" ? "Moved the router" : "Added an extender";
    setLastResult(
      after > before + 0.005
        ? `${what} — strong signal now covers ${pct(after)} of your home (was ${pct(before)}).`
        : `${what}. It was already close to the best spot: ${pct(after)} strong coverage.`
    );
  };

  /* ------------------------------------------------------------ shortcuts */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable=true], [role=combobox], [role=listbox]")) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        lastChangeWasDetection.current = false;
        if (e.shiftKey) fp.redo();
        else fp.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        fp.redo();
        return;
      }
      if (e.key === "Escape") {
        setMeasure(null);
        setMeasureMeters(null);
        setPlacingExtender(false);
        setSelectedWallId(null);
      }
      if (step !== "walls" || mod || measure) return;
      if ((e.key === "Delete" || e.key === "Backspace") && selectedWallId) {
        e.preventDefault();
        commitWalls((ws) => ws.filter((w) => w.id !== selectedWallId));
        setSelectedWallId(null);
      }
      const k = e.key.toLowerCase();
      if (k === "d") setTool("draw");
      if (k === "v" || k === "s") setTool("select");
      if (k === "e") setTool("erase");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fp, step, selectedWallId, commitWalls, measure]);

  /* ------------------------------------------------------------ navigation */

  const canEnter = (s: Step) => s !== "wifi" || fp.walls.length > 0;
  const goTo = (s: Step) => {
    if (!canEnter(s)) return;
    setPlacingExtender(false);
    cancelMeasure();
    setStep(s);
    if (s === "wifi") {
      // Make sure the router sits on the plan.
      const b = wallsBounds(fp.walls);
      const router = devices.find((d) => d.type === "router");
      if (b && router && (router.x < b.minX || router.x > b.maxX || router.y < b.minY || router.y > b.maxY)) {
        setDevices((ds) =>
          ds.map((d) => (d.type === "router" ? { ...d, x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } : d))
        );
      }
    }
  };
  const stepIndex = STEPS.findIndex((s) => s.id === step);

  const loadSample = () => {
    setImage(null);
    lastChangeWasDetection.current = false;
    commitWalls(sampleLayout());
    fp.setScale(SAMPLE_SCALE);
    cancelMeasure();
    setDevices([{ id: "router", type: "router", x: 250, y: 180 }]);
    setDetection({ status: "idle", count: 0, ms: 0 });
    setLastResult(null);
    setStep("wifi");
  };

  const startBlank = () => {
    setTool("draw");
    setStep("walls");
  };

  /* ----------------------------------------------------------------- view */

  const showEmptyState = step === "plan" && !image && fp.walls.length === 0;

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    handleFile(Array.from(e.dataTransfer.files).find((f) => f.type.startsWith("image/")) ?? e.dataTransfer.files[0]);
  };

  return (
    <TooltipProvider delayDuration={300}>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <div className="mx-auto w-full max-w-[1480px] space-y-4 px-3 py-4 sm:px-6">
        <div className="rounded-xl bg-neutral-100 p-1.5">
          <Stepper step={step} onChange={goTo} canEnter={canEnter} />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(320px,380px)_minmax(0,1fr)]">
          <aside className="order-2 flex flex-col rounded-xl border bg-white p-4 shadow-sm lg:order-1 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-y-auto">
            <div className="flex-1">
              {step === "plan" && (
                <PlanPanel
                  hasImage={!!image}
                  wallCount={fp.walls.length}
                  detection={detection}
                  options={detectOptions}
                  thickMaterial={thickMaterial}
                  thinMaterial={thinMaterial}
                  scaleCard={scaleCard}
                  onUpload={() => fileInputRef.current?.click()}
                  onSample={loadSample}
                  onBlank={startBlank}
                  onRemoveImage={() => {
                    setImage(null);
                    setDetection({ status: "idle", count: 0, ms: 0 });
                  }}
                  onOptionsChange={(o) => {
                    setDetectOptions(o);
                    redetect(o, thickMaterial, thinMaterial, 180);
                  }}
                  onMaterialsChange={(thick, thin) => {
                    setThickMaterial(thick);
                    setThinMaterial(thin);
                    redetect(detectOptions, thick, thin);
                  }}
                  onRedetect={() => {
                    lastChangeWasDetection.current = false;
                    redetect();
                  }}
                />
              )}
              {step === "walls" && (
                <WallsPanel
                  tool={tool}
                  onToolChange={setTool}
                  material={material}
                  onMaterialChange={(m) => {
                    setMaterial(m);
                    if (selectedWall && tool === "select")
                      commitWalls((ws) => ws.map((w) => (w.id === selectedWall.id ? { ...w, material: m } : w)));
                  }}
                  band={band}
                  snapping={snapping}
                  onSnappingChange={setSnapping}
                  selectedWall={selectedWall}
                  metersPerUnit={mpu}
                  unit={unit}
                  onDeleteSelected={() => {
                    commitWalls((ws) => ws.filter((w) => w.id !== selectedWallId));
                    setSelectedWallId(null);
                  }}
                  onApplyMaterialToAll={() => commitWalls((ws) => ws.map((w) => ({ ...w, material })))}
                  wallCount={fp.walls.length}
                  canUndo={fp.canUndo}
                  canRedo={fp.canRedo}
                  onUndo={() => {
                    lastChangeWasDetection.current = false;
                    fp.undo();
                  }}
                  onRedo={fp.redo}
                  onClear={() => commitWalls([])}
                />
              )}
              {step === "wifi" && (
                <WifiPanel
                  band={band}
                  onBandChange={setBand}
                  coverage={coverage}
                  devices={devices}
                  status={resolved.status}
                  optimizing={optimizing}
                  lastResult={lastResult}
                  onOptimize={optimize}
                  placingExtender={placingExtender}
                  onTogglePlacing={() => setPlacingExtender((v) => !v)}
                  onRemoveExtender={(id) => setDevices((ds) => ds.filter((d) => d.id !== id))}
                  scaleCard={scaleCard}
                />
              )}
            </div>

            {!showEmptyState && (
              <div className="mt-6 flex items-center justify-between gap-2 border-t pt-4">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={stepIndex === 0}
                  onClick={() => goTo(STEPS[stepIndex - 1].id)}
                >
                  <ArrowLeft /> Back
                </Button>
                {stepIndex < STEPS.length - 1 && (
                  <Button
                    size="sm"
                    disabled={!canEnter(STEPS[stepIndex + 1].id)}
                    onClick={() => goTo(STEPS[stepIndex + 1].id)}
                  >
                    {step === "plan" ? "Review walls" : "See Wi-Fi coverage"} <ArrowRight />
                  </Button>
                )}
              </div>
            )}
          </aside>

          <section
            ref={canvasSectionRef}
            className="order-1 min-w-0 space-y-2 lg:order-2"
            onDragOver={(e) => {
              if (Array.from(e.dataTransfer.types).includes("Files")) {
                e.preventDefault();
                setDragOver(true);
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
            }}
            onDrop={onDrop}
          >
            <CanvasHint
              step={step}
              tool={tool}
              placing={placingExtender}
              measuring={measure ? (measure.line && wallLength(measure.line) >= 10 ? "adjust" : "place") : null}
            />

            <PlanCanvas
              step={step}
              walls={fp.walls}
              devices={devices}
              deviceStatus={resolved.status}
              image={showImage ? image : null}
              imageElement={imageElement}
              imageOpacity={step === "wifi" ? imageOpacity * 0.6 : imageOpacity}
              heatmap={heatmap}
              tool={tool}
              material={material}
              snapping={snapping}
              selectedWallId={selectedWallId}
              placingExtender={placingExtender}
              metersPerUnit={mpu}
              unit={unit}
              scaleRef={fp.scale}
              measuring={measure !== null}
              measureLine={measure?.line ?? null}
              measureMeters={measureMeters}
              onMeasureLine={(line) => setMeasure({ line })}
              readSignal={readSignal}
              onAddWall={(w) => commitWalls((ws) => [...ws, w])}
              onSelectWall={setSelectedWallId}
              onEraseWall={(id) => commitWalls((ws) => ws.filter((w) => w.id !== id))}
              onMoveDevice={(id, p, final) => {
                setDevices((ds) => ds.map((d) => (d.id === id ? { ...d, ...p } : d)));
                if (final) setLastResult(null);
              }}
              onPlaceExtender={(p) => {
                setDevices((ds) => [...ds, { id: uid("extender"), type: "extender", ...p }]);
                setPlacingExtender(false);
              }}
              overlay={
                <>
                  {showEmptyState && (
                    <EmptyState
                      onUpload={() => fileInputRef.current?.click()}
                      onSample={loadSample}
                      onBlank={startBlank}
                    />
                  )}
                  {dragOver && (
                    <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-primary/5 backdrop-blur-[1px]">
                      <p className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium shadow">
                        <Upload className="size-4" /> Drop to trace your floor plan
                      </p>
                    </div>
                  )}
                  {image && !showEmptyState && (
                    <ImageControls
                      visible={showImage}
                      onToggle={() => setShowImage((v) => !v)}
                      opacity={imageOpacity}
                      onOpacity={setImageOpacity}
                    />
                  )}
                </>
              }
            />

            {step === "wifi" && <HeatmapLegend />}
          </section>
        </div>
      </div>
    </TooltipProvider>
  );
}

/* ------------------------------------------------------------------------ */

function CanvasHint({
  step,
  tool,
  placing,
  measuring,
}: {
  step: Step;
  tool: WallTool;
  placing: boolean;
  measuring: "place" | "adjust" | null;
}) {
  if (measuring)
    return (
      <p className="px-1 text-xs font-medium text-violet-700">
        {measuring === "place"
          ? "Click point A, then point B (or drag from A to B) · snaps to walls · Shift for free placement · Esc to cancel"
          : "Drag A or B to fine-tune · click elsewhere to measure again · then enter the distance in the panel"}
      </p>
    );
  let text = "Drop a floor plan image onto the canvas, or paste one with ⌘/Ctrl + V.";
  if (step === "walls")
    text =
      tool === "draw"
        ? "Drag to draw a wall · Shift for any angle · Esc to cancel · ⌘Z to undo"
        : tool === "select"
          ? "Click a wall to select it · Delete to remove · Esc to deselect"
          : "Click or drag across walls to erase them";
  if (step === "wifi")
    text = placing
      ? "Click where you want to place the extender · Esc to cancel"
      : "Drag the router or extenders · hover to read signal strength";
  return <p className="px-1 text-xs text-neutral-500">{text}</p>;
}

function EmptyState({ onUpload, onSample, onBlank }: { onUpload: () => void; onSample: () => void; onBlank: () => void }) {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border-2 border-dashed border-neutral-300 bg-white/90 p-6 text-center shadow-sm backdrop-blur sm:p-8">
        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <ImageUp className="size-6" />
        </div>
        <h2 className="text-lg font-semibold">Drop your floor plan here</h2>
        <p className="mt-1 text-sm text-neutral-600">
          PNG or JPG. Nest traces the walls automatically, so there&apos;s nothing to draw.
        </p>
        <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
          <Button onClick={onUpload}>
            <Upload /> Choose image
          </Button>
          <Button variant="outline" onClick={onSample}>
            <LayoutTemplate /> Try a sample
          </Button>
        </div>
        <button type="button" onClick={onBlank} className="mt-3 inline-flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-800">
          <PenLine className="size-3" /> or draw walls by hand
        </button>
      </div>
    </div>
  );
}

function ImageControls({
  visible,
  onToggle,
  opacity,
  onOpacity,
}: {
  visible: boolean;
  onToggle: () => void;
  opacity: number;
  onOpacity: (v: number) => void;
}) {
  return (
    <div className="absolute right-2 top-2 z-10 flex items-center gap-2 rounded-lg border bg-white/95 px-2 py-1 shadow-sm backdrop-blur">
      <Button
        variant="ghost"
        size="icon"
        className="size-7"
        onClick={onToggle}
        aria-label={visible ? "Hide floor plan image" : "Show floor plan image"}
      >
        {visible ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
      </Button>
      <Slider
        className={cn("w-20 sm:w-24", !visible && "opacity-40")}
        min={0.1}
        max={1}
        step={0.05}
        value={[opacity]}
        disabled={!visible}
        onValueChange={([v]) => onOpacity(v)}
        aria-label="Floor plan image opacity"
      />
    </div>
  );
}

function HeatmapLegend() {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-neutral-600" aria-label="Signal legend">
      {SIGNAL_LEVELS.map((l, i) => (
        <li key={l.key} className="flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: l.color }} />
          <SignalIcon level={l.key} className="size-3.5 text-neutral-500" />
          <span className="font-medium text-neutral-800">{l.label}</span>
          <span className="tabular-nums text-neutral-400">
            {Number.isFinite(l.min) ? `≥ ${l.min}` : `< ${SIGNAL_LEVELS[i - 1].min}`} dBm
          </span>
        </li>
      ))}
    </ul>
  );
}
