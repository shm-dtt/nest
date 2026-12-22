"use client";

import React, { useEffect, useRef, useState } from "react";
import { Stage, Layer, Line, Circle, Arc, Group, Image as KonvaImage, Label, Tag, Text, Rect } from "react-konva";
import type Konva from "konva";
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
} from "@/types";
import type { DeviceStatus } from "@/lib/signal";
import { snapAngle, snapToEndpoint, snapToWall, uid, wallLength } from "@/lib/geometry";
import { formatLength, type LengthUnit } from "@/lib/units";
import { signalLevel, WALL_MATERIALS, WALL_STROKE, WORLD } from "@/utils/constants";
import { useElementWidth } from "@/hooks/useElementWidth";
import { SignalIcon } from "./SignalIcon";

interface PlanCanvasProps {
  step: Step;
  walls: Wall[];
  devices: NetworkDevice[];
  deviceStatus: DeviceStatus[];
  image: BackgroundImage | null;
  imageElement: HTMLImageElement | null;
  imageOpacity: number;
  heatmap: { canvas: HTMLCanvasElement; width: number; height: number } | null;
  tool: WallTool;
  material: WallMaterial;
  snapping: boolean;
  selectedWallId: string | null;
  placingExtender: boolean;
  metersPerUnit: number;
  unit: LengthUnit;
  /** Scale reference to show (plan step). */
  scaleRef: ScaleReference | null;
  /** Measure mode: the user is marking A → B to set the scale. */
  measuring: boolean;
  measureLine: Segment | null;
  measureMeters: number | null;
  onMeasureLine: (line: Segment) => void;
  readSignal: (p: Position) => number | null;
  onAddWall: (wall: Wall) => void;
  onSelectWall: (id: string | null) => void;
  onEraseWall: (id: string) => void;
  onMoveDevice: (id: string, p: Position, final: boolean) => void;
  onPlaceExtender: (p: Position) => void;
  overlay?: React.ReactNode;
}

type Draft = { x1: number; y1: number; x2: number; y2: number };

const SNAP_RADIUS = 14;

const clampToWorld = (p: Position): Position => ({
  x: Math.max(0, Math.min(WORLD.width, p.x)),
  y: Math.max(0, Math.min(WORLD.height, p.y)),
});

export default function PlanCanvas(props: PlanCanvasProps) {
  const {
    step,
    walls,
    devices,
    deviceStatus,
    image,
    imageElement,
    imageOpacity,
    heatmap,
    tool,
    material,
    snapping,
    selectedWallId,
    placingExtender,
    metersPerUnit,
    unit,
    scaleRef,
    measuring,
    measureLine,
    measureMeters,
    onMeasureLine,
    readSignal,
    onAddWall,
    onSelectWall,
    onEraseWall,
    onMoveDevice,
    onPlaceExtender,
    overlay,
  } = props;

  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const scale = width / WORLD.width;
  const height = WORLD.height * scale;
  // Keep handles a comfortable size on small screens.
  const handleScale = Math.min(1.8, Math.max(1, 1 / (scale || 1)));

  const [draft, setDraft] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const [cursor, setCursor] = useState<Position | null>(null);
  const [snapTarget, setSnapTarget] = useState<Position | null>(null);
  const [hoverWallId, setHoverWallId] = useState<string | null>(null);
  const [hoverDevice, setHoverDevice] = useState(false);
  const [draggingDevice, setDraggingDevice] = useState(false);
  const erasingRef = useRef(false);

  // Measure mode: "drag" = pointer is down after placing A; "awaitB" = A placed by a click, waiting for B.
  const [measurePhase, setMeasurePhase] = useState<"drag" | "awaitB" | null>(null);
  const [wasMeasuring, setWasMeasuring] = useState(measuring);
  if (wasMeasuring !== measuring) {
    setWasMeasuring(measuring);
    setMeasurePhase(null);
  }

  const drawing = step === "walls" && tool === "draw" && !measuring;
  const wallsInteractive = step === "walls" && tool !== "draw" && !measuring;

  const setDraftBoth = (d: Draft | null) => {
    draftRef.current = d;
    setDraft(d);
  };

  // Finish a wall even if the pointer is released outside the canvas.
  useEffect(() => {
    if (!draft) return;
    const finish = () => {
      const d = draftRef.current;
      if (d && wallLength(d) >= 10) onAddWall({ id: uid("wall"), ...d, material });
      setDraftBoth(null);
    };
    const cancel = (e: KeyboardEvent) => e.key === "Escape" && setDraftBoth(null);
    window.addEventListener("pointerup", finish);
    window.addEventListener("keydown", cancel);
    return () => {
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("keydown", cancel);
    };
  }, [draft !== null, material, onAddWall]); // eslint-disable-line react-hooks/exhaustive-deps

  // A press-drag-release places both points; a click without dragging waits for a second click.
  useEffect(() => {
    if (measurePhase !== "drag") return;
    const up = () => setMeasurePhase(measureLine && wallLength(measureLine) >= 10 ? null : "awaitB");
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, [measurePhase, measureLine]);

  useEffect(() => {
    const stop = () => (erasingRef.current = false);
    window.addEventListener("pointerup", stop);
    return () => window.removeEventListener("pointerup", stop);
  }, []);

  const pointer = (e: Konva.KonvaEventObject<PointerEvent>): Position | null => {
    const p = e.target.getStage()?.getRelativePointerPosition();
    return p ? clampToWorld(p) : null;
  };

  const snapPoint = (p: Position, from?: Position, free = false): { p: Position; snapped: Position | null } => {
    if (!snapping || free) return { p, snapped: null };
    const end = snapToEndpoint(p, walls, SNAP_RADIUS / Math.min(1, scale || 1));
    if (end) return { p: end, snapped: end };
    return { p: from ? snapAngle(from, p) : p, snapped: null };
  };

  /** Measuring snaps to wall corners, then to wall lines (along the A→B direction). */
  const snapMeasure = (p: Position, from?: Position, free = false): { p: Position; snapped: Position | null } => {
    if (!snapping || free) return { p, snapped: null };
    const radius = SNAP_RADIUS / Math.min(1, scale || 1);
    const end = snapToEndpoint(p, walls, radius);
    if (end) return { p: end, snapped: end };
    const q = from ? snapAngle(from, p) : p;
    const onWall = snapToWall(q, walls, radius, from);
    return onWall ? { p: onWall, snapped: onWall } : { p: q, snapped: null };
  };

  const handlePointerDown = (e: Konva.KonvaEventObject<PointerEvent>) => {
    const p = pointer(e);
    if (!p) return;
    if (measuring) {
      if (e.target.hasName("measure-handle")) return;
      if (measurePhase === "awaitB" && measureLine) {
        const b = snapMeasure(p, { x: measureLine.x1, y: measureLine.y1 }, e.evt.shiftKey).p;
        onMeasureLine({ ...measureLine, x2: b.x, y2: b.y });
        setMeasurePhase(null);
      } else {
        const a = snapMeasure(p, undefined, e.evt.shiftKey).p;
        onMeasureLine({ x1: a.x, y1: a.y, x2: a.x, y2: a.y });
        setMeasurePhase("drag");
      }
      return;
    }
    if (drawing) {
      const start = snapPoint(p, undefined, e.evt.shiftKey).p;
      setDraftBoth({ x1: start.x, y1: start.y, x2: start.x, y2: start.y });
      return;
    }
    if (step === "walls" && tool === "erase") erasingRef.current = true;
    if (step === "walls" && tool === "select" && e.target === e.target.getStage()) onSelectWall(null);
    if (step === "wifi" && placingExtender) onPlaceExtender(p);
  };

  const handlePointerMove = (e: Konva.KonvaEventObject<PointerEvent>) => {
    const p = pointer(e);
    if (!p) return;
    setCursor(p);
    if (measuring) {
      const from = measurePhase && measureLine ? { x: measureLine.x1, y: measureLine.y1 } : undefined;
      const { p: q, snapped } = snapMeasure(p, from, e.evt.shiftKey);
      setSnapTarget(snapped);
      if (from && measureLine) onMeasureLine({ ...measureLine, x2: q.x, y2: q.y });
      return;
    }
    if (drawing) {
      const d = draftRef.current;
      const { p: q, snapped } = snapPoint(p, d ? { x: d.x1, y: d.y1 } : undefined, e.evt.shiftKey);
      setSnapTarget(snapped);
      if (d) setDraftBoth({ ...d, x2: q.x, y2: q.y });
    }
  };

  const handlePointerLeave = () => {
    setCursor(null);
    setSnapTarget(null);
    setHoverWallId(null);
  };

  const router = devices.find((d) => d.type === "router");
  const statusOf = (id: string) => deviceStatus.find((s) => s.id === id);

  const hoverSignal =
    step === "wifi" && cursor && !draggingDevice && !placingExtender && !measuring ? readSignal(cursor) : null;

  const cssCursor = measuring
    ? "crosshair"
    : draggingDevice
    ? "grabbing"
    : hoverDevice && step === "wifi"
      ? "grab"
      : drawing || (step === "wifi" && placingExtender)
        ? "crosshair"
        : wallsInteractive && hoverWallId
          ? "pointer"
          : "default";

  let extenderNo = 0;

  return (
    <div
      ref={containerRef}
      className="relative w-full overflow-hidden rounded-xl border bg-white shadow-sm"
      style={{ height: height || undefined, aspectRatio: height ? undefined : `${WORLD.width} / ${WORLD.height}`, cursor: cssCursor }}
    >
      {width > 0 && (
        <Stage
          width={width}
          height={height}
          scaleX={scale}
          scaleY={scale}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          style={{ touchAction: drawing || placingExtender || measuring ? "none" : "pan-y" }}
        >
          <Layer listening={false}>
            <Rect x={0} y={0} width={WORLD.width} height={WORLD.height} fill="#fbfbfa" />
            <GridLines />
            {image && imageElement && (
              <KonvaImage
                image={imageElement}
                x={image.x}
                y={image.y}
                width={image.width}
                height={image.height}
                opacity={imageOpacity}
              />
            )}
            {step === "wifi" && heatmap && (
              <KonvaImage image={heatmap.canvas} x={0} y={0} width={heatmap.width} height={heatmap.height} />
            )}
          </Layer>

          <Layer>
            {walls.map((w) => {
              const selected = w.id === selectedWallId && step === "walls";
              const hovered = w.id === hoverWallId && wallsInteractive;
              return (
                <Group key={w.id}>
                  {(selected || hovered) && (
                    <Line
                      points={[w.x1, w.y1, w.x2, w.y2]}
                      stroke={tool === "erase" ? "#dc3c3d" : "#2563eb"}
                      strokeWidth={WALL_STROKE + 8}
                      lineCap="round"
                      opacity={selected ? 0.45 : 0.25}
                      listening={false}
                    />
                  )}
                  <Line
                    points={[w.x1, w.y1, w.x2, w.y2]}
                    stroke={WALL_MATERIALS[w.material].color}
                    strokeWidth={WALL_STROKE}
                    lineCap="round"
                    hitStrokeWidth={18}
                    listening={wallsInteractive}
                    onPointerDown={(e) => {
                      e.cancelBubble = true;
                      if (tool === "erase") {
                        erasingRef.current = true;
                        onEraseWall(w.id);
                      } else onSelectWall(w.id);
                    }}
                    onPointerEnter={() => {
                      setHoverWallId(w.id);
                      if (tool === "erase" && erasingRef.current) onEraseWall(w.id);
                    }}
                    onPointerLeave={() => setHoverWallId((id) => (id === w.id ? null : id))}
                  />
                </Group>
              );
            })}

            {draft && (
              <>
                <Line
                  points={[draft.x1, draft.y1, draft.x2, draft.y2]}
                  stroke={WALL_MATERIALS[material].color}
                  strokeWidth={WALL_STROKE}
                  lineCap="round"
                  opacity={0.75}
                  listening={false}
                />
                {wallLength(draft) > 12 && (
                  <Label
                    x={(draft.x1 + draft.x2) / 2}
                    y={(draft.y1 + draft.y2) / 2 - 14 * handleScale}
                    scaleX={handleScale}
                    scaleY={handleScale}
                    listening={false}
                  >
                    <Tag fill="#111827" cornerRadius={4} pointerDirection="down" pointerWidth={8} pointerHeight={5} />
                    <Text
                      text={formatLength(wallLength(draft) * metersPerUnit, unit)}
                      fill="#fff"
                      fontSize={11}
                      padding={4}
                    />
                  </Label>
                )}
              </>
            )}
            {(drawing || measuring) && snapTarget && (
              <Circle
                x={snapTarget.x}
                y={snapTarget.y}
                radius={7 * handleScale}
                stroke="#2563eb"
                strokeWidth={2}
                listening={false}
              />
            )}
          </Layer>

          {step === "wifi" && (
            <Layer listening={!measuring}>
              {router &&
                devices
                  .filter((d) => d.type === "extender")
                  .map((d) => {
                    const s = statusOf(d.id);
                    const color = s?.active ? signalLevel(s.backhaul ?? -100).color : "#9ca3af";
                    return (
                      <Line
                        key={`link-${d.id}`}
                        points={[router.x, router.y, d.x, d.y]}
                        stroke={color}
                        strokeWidth={2}
                        dash={[8, 6]}
                        opacity={0.9}
                        listening={false}
                      />
                    );
                  })}

              {devices.map((d) => {
                const isRouter = d.type === "router";
                const s = statusOf(d.id);
                const inactive = !isRouter && s && !s.active;
                if (!isRouter) extenderNo++;
                const label = isRouter ? "Router" : `Extender ${extenderNo}`;
                return (
                  <Group
                    key={d.id}
                    x={d.x}
                    y={d.y}
                    draggable={!placingExtender}
                    onPointerEnter={() => setHoverDevice(true)}
                    onPointerLeave={() => setHoverDevice(false)}
                    onDragStart={() => setDraggingDevice(true)}
                    onDragMove={(e) => {
                      const p = clampToWorld({ x: e.target.x(), y: e.target.y() });
                      e.target.position(p);
                      onMoveDevice(d.id, p, false);
                    }}
                    onDragEnd={(e) => {
                      setDraggingDevice(false);
                      onMoveDevice(d.id, clampToWorld({ x: e.target.x(), y: e.target.y() }), true);
                    }}
                  >
                    <Group scaleX={handleScale} scaleY={handleScale}>
                      <Circle radius={26} fill="transparent" />
                      <Circle
                        radius={isRouter ? 16 : 13}
                        fill={isRouter ? "#0f172a" : inactive ? "#9ca3af" : "#2563eb"}
                        stroke="#fff"
                        strokeWidth={3}
                        shadowColor="#000"
                        shadowOpacity={0.25}
                        shadowBlur={6}
                        shadowOffsetY={2}
                      />
                      <WifiGlyph size={isRouter ? 1 : 0.8} />
                      <Label y={isRouter ? 22 : 19} listening={false}>
                        <Tag
                          fill="#ffffff"
                          opacity={0.95}
                          cornerRadius={4}
                          stroke="rgba(11,11,11,0.12)"
                          strokeWidth={1}
                        />
                        <Text
                          text={inactive ? `${label} · no link` : label}
                          fontSize={11}
                          fontStyle="600"
                          fill="#191919"
                          padding={3}
                        />
                      </Label>
                    </Group>
                  </Group>
                );
              })}
            </Layer>
          )}

          {measuring && measureLine && (
            <Layer>
              <Ruler
                line={measureLine}
                label={measureMeters !== null && wallLength(measureLine) >= 10 ? formatLength(measureMeters, unit) : null}
                handleScale={handleScale}
                editable={measurePhase === null}
                onChange={(line, end) => {
                  const other = end === "a" ? { x: line.x2, y: line.y2 } : { x: line.x1, y: line.y1 };
                  const moved = end === "a" ? { x: line.x1, y: line.y1 } : { x: line.x2, y: line.y2 };
                  const q = snapMeasure(clampToWorld(moved), other).p;
                  const next = end === "a" ? { ...line, x1: q.x, y1: q.y } : { ...line, x2: q.x, y2: q.y };
                  onMeasureLine(next);
                  return q;
                }}
              />
            </Layer>
          )}
          {!measuring && step === "plan" && scaleRef && (
            <Layer listening={false} opacity={0.8}>
              <Ruler line={scaleRef} label={formatLength(scaleRef.meters, unit)} handleScale={handleScale} editable={false} />
            </Layer>
          )}
        </Stage>
      )}

      {hoverSignal !== null && cursor && !hoverDevice && (
        <SignalReadout dbm={hoverSignal} left={cursor.x * scale} top={cursor.y * scale} containerWidth={width} />
      )}

      {overlay}
    </div>
  );
}

const RULER_COLOR = "#7c3aed";

/** Dimension-line style A → B ruler with end ticks, lettered handles and a distance label. */
function Ruler({
  line,
  label,
  handleScale,
  editable,
  onChange,
}: {
  line: Segment;
  label: string | null;
  handleScale: number;
  editable: boolean;
  onChange?: (line: Segment, end: "a" | "b") => Position;
}) {
  const len = wallLength(line);
  const nx = len ? -(line.y2 - line.y1) / len : 0;
  const ny = len ? (line.x2 - line.x1) / len : 1;
  const tick = 9 * handleScale;
  const tickAt = (x: number, y: number) => [x - nx * tick, y - ny * tick, x + nx * tick, y + ny * tick];
  const ends = [
    { key: "a" as const, x: line.x1, y: line.y1, letter: "A" },
    { key: "b" as const, x: line.x2, y: line.y2, letter: "B" },
  ];
  return (
    <>
      <Line points={[line.x1, line.y1, line.x2, line.y2]} stroke="#fff" strokeWidth={5 * handleScale} lineCap="round" listening={false} />
      <Line
        points={[line.x1, line.y1, line.x2, line.y2]}
        stroke={RULER_COLOR}
        strokeWidth={2 * handleScale}
        dash={[8 * handleScale, 5 * handleScale]}
        listening={false}
      />
      {len >= 4 && (
        <>
          <Line points={tickAt(line.x1, line.y1)} stroke={RULER_COLOR} strokeWidth={2 * handleScale} listening={false} />
          <Line points={tickAt(line.x2, line.y2)} stroke={RULER_COLOR} strokeWidth={2 * handleScale} listening={false} />
        </>
      )}
      {label && len >= 10 && (
        <Label x={(line.x1 + line.x2) / 2} y={(line.y1 + line.y2) / 2 - 10 * handleScale} scaleX={handleScale} scaleY={handleScale} listening={false}>
          <Tag fill={RULER_COLOR} cornerRadius={4} pointerDirection="down" pointerWidth={8} pointerHeight={5} />
          <Text text={label} fill="#fff" fontSize={12} fontStyle="600" padding={4} />
        </Label>
      )}
      {ends.map((end) => (
        <Group
          key={end.key}
          x={end.x}
          y={end.y}
          draggable={editable}
          listening={editable}
          onDragMove={(e) => {
            if (!onChange) return;
            const moved = { ...line };
            if (end.key === "a") Object.assign(moved, { x1: e.target.x(), y1: e.target.y() });
            else Object.assign(moved, { x2: e.target.x(), y2: e.target.y() });
            e.target.position(onChange(moved, end.key));
          }}
        >
          <Group scaleX={handleScale} scaleY={handleScale}>
            <Circle
              name="measure-handle"
              radius={8}
              fill="#fff"
              stroke={RULER_COLOR}
              strokeWidth={2}
              hitStrokeWidth={22}
              shadowColor="#000"
              shadowOpacity={0.2}
              shadowBlur={4}
            />
            <Text
              text={end.letter}
              x={-8}
              y={-5.5}
              width={16}
              align="center"
              fontSize={11}
              fontStyle="700"
              fill={RULER_COLOR}
              listening={false}
            />
          </Group>
        </Group>
      ))}
    </>
  );
}

function GridLines() {
  const lines: React.ReactNode[] = [];
  for (let x = 40; x < WORLD.width; x += 40)
    lines.push(<Line key={`v${x}`} points={[x, 0, x, WORLD.height]} stroke="#eeeeec" strokeWidth={1} />);
  for (let y = 40; y < WORLD.height; y += 40)
    lines.push(<Line key={`h${y}`} points={[0, y, WORLD.width, y]} stroke="#eeeeec" strokeWidth={1} />);
  return <>{lines}</>;
}

/** Small Wi-Fi symbol drawn with Konva arcs (centered on the device). */
function WifiGlyph({ size }: { size: number }) {
  return (
    <Group scaleX={size} scaleY={size} y={4} listening={false}>
      <Circle radius={2} fill="#fff" />
      <Arc innerRadius={5} outerRadius={6.8} angle={90} rotation={-135} fill="#fff" />
      <Arc innerRadius={9.5} outerRadius={11.3} angle={90} rotation={-135} fill="#fff" />
    </Group>
  );
}

function SignalReadout({ dbm, left, top, containerWidth }: { dbm: number; left: number; top: number; containerWidth: number }) {
  const level = signalLevel(dbm);
  const flip = left > containerWidth - 190;
  return (
    <div
      className="pointer-events-none absolute z-10 flex items-center gap-2 rounded-md border bg-white/95 px-2.5 py-1.5 text-xs shadow-md backdrop-blur"
      style={{ left: flip ? left - 14 : left + 14, top: top + 14, transform: flip ? "translateX(-100%)" : undefined }}
    >
      <span className="inline-block size-2.5 rounded-full ring-2 ring-white" style={{ background: level.color }} />
      <SignalIcon level={level.key} className="size-3.5 text-neutral-600" />
      <span className="font-semibold text-neutral-900">{level.label}</span>
      <span className="tabular-nums text-neutral-500">{Math.round(dbm)} dBm</span>
    </div>
  );
}
