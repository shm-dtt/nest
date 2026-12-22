"use client";

import React, { useEffect, useRef, useState } from "react";
import { Stage, Layer, Line, Circle, Arc, Group, Image as KonvaImage, Label, Tag, Text, Rect } from "react-konva";
import type Konva from "konva";
import type { BackgroundImage, NetworkDevice, Position, Step, Wall, WallMaterial, WallTool } from "@/types";
import type { DeviceStatus } from "@/lib/signal";
import { snapAngle, snapToEndpoint, uid, wallLength } from "@/lib/geometry";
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

  const drawing = step === "walls" && tool === "draw";
  const wallsInteractive = step === "walls" && tool !== "draw";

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

  const handlePointerDown = (e: Konva.KonvaEventObject<PointerEvent>) => {
    const p = pointer(e);
    if (!p) return;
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
    step === "wifi" && cursor && !draggingDevice && !placingExtender ? readSignal(cursor) : null;

  const cssCursor = draggingDevice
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
          style={{ touchAction: drawing || placingExtender ? "none" : "pan-y" }}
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
                      text={`${(wallLength(draft) * metersPerUnit).toFixed(1)} m`}
                      fill="#fff"
                      fontSize={11}
                      padding={4}
                    />
                  </Label>
                )}
              </>
            )}
            {drawing && snapTarget && (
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
            <Layer>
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
        </Stage>
      )}

      {hoverSignal !== null && cursor && !hoverDevice && (
        <SignalReadout dbm={hoverSignal} left={cursor.x * scale} top={cursor.y * scale} containerWidth={width} />
      )}

      {overlay}
    </div>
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
