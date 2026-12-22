"use client";

import { Loader2, Plus, Sparkles, Trash2, X, MousePointerClick } from "lucide-react";
import type { NetworkDevice, WifiBand } from "@/types";
import type { Coverage, DeviceStatus } from "@/lib/signal";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { signalLevel } from "@/utils/constants";
import { CoverageCard } from "./CoverageCard";
import { SignalIcon } from "./SignalIcon";
import type { ReactNode } from "react";

export type OptimizeTarget = "router" | "extender";

interface WifiPanelProps {
  band: WifiBand;
  onBandChange: (b: WifiBand) => void;
  coverage: Coverage | null;
  devices: NetworkDevice[];
  status: DeviceStatus[];
  optimizing: { target: OptimizeTarget; progress: number } | null;
  lastResult: string | null;
  onOptimize: (t: OptimizeTarget) => void;
  placingExtender: boolean;
  onTogglePlacing: () => void;
  onRemoveExtender: (id: string) => void;
  scaleCard: ReactNode;
}

export function WifiPanel(p: WifiPanelProps) {
  const extenders = p.devices.filter((d) => d.type === "extender");
  const busy = p.optimizing !== null;
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-semibold">Find the best spot</h2>
        <p className="mt-1 text-sm text-neutral-600">
          Drag the router on the map, or let Nest find the spot with the most even coverage. Hover anywhere to read the
          signal.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-lg bg-neutral-100 p-1" role="radiogroup" aria-label="Wi-Fi band">
        {(["2.4", "5"] as const).map((b) => (
          <button
            key={b}
            type="button"
            role="radio"
            aria-checked={p.band === b}
            onClick={() => p.onBandChange(b)}
            className={cn(
              "rounded-md py-1.5 text-sm font-medium transition",
              p.band === b ? "bg-white text-neutral-900 shadow-sm" : "text-neutral-600 hover:text-neutral-900"
            )}
          >
            {b} GHz
            <span className="ml-1 text-[11px] font-normal text-neutral-500">{b === "2.4" ? "range" : "speed"}</span>
          </button>
        ))}
      </div>

      <div className="space-y-2">
        <Button className="h-10 w-full" disabled={busy} onClick={() => p.onOptimize("router")}>
          {p.optimizing?.target === "router" ? (
            <>
              <Loader2 className="animate-spin" /> Searching… {Math.round(p.optimizing.progress * 100)}%
            </>
          ) : (
            <>
              <Sparkles /> Find best router spot
            </>
          )}
        </Button>
        {p.lastResult && (
          <p className="rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-950" role="status">
            {p.lastResult}
          </p>
        )}
      </div>

      {p.coverage && (
        <div className="rounded-lg border p-3">
          <CoverageCard coverage={p.coverage} />
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">Extenders</h3>
          <span className="text-xs text-neutral-500">{extenders.length} placed</span>
        </div>
        <p className="text-xs text-neutral-500">
          An extender repeats the router&apos;s signal, so it needs a decent link to the router itself.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant={p.placingExtender ? "secondary" : "outline"}
            size="sm"
            disabled={busy}
            onClick={p.onTogglePlacing}
          >
            {p.placingExtender ? (
              <>
                <X /> Cancel
              </>
            ) : (
              <>
                <Plus /> Place manually
              </>
            )}
          </Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => p.onOptimize("extender")}>
            {p.optimizing?.target === "extender" ? <Loader2 className="animate-spin" /> : <Sparkles />}
            Suggest spot
          </Button>
        </div>
        {p.placingExtender && (
          <p className="flex items-center gap-1.5 rounded-md bg-blue-50 px-3 py-2 text-xs text-blue-900">
            <MousePointerClick className="size-3.5" /> Click on the map where you want the extender.
          </p>
        )}
        {extenders.length > 0 && (
          <ul className="space-y-1.5">
            {extenders.map((e, i) => {
              const s = p.status.find((x) => x.id === e.id);
              const level = signalLevel(s?.backhaul ?? -120);
              return (
                <li key={e.id} className="flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs">
                  <span className="font-medium">Extender {i + 1}</span>
                  <span className="flex flex-1 items-center gap-1.5 text-neutral-600">
                    <span className="inline-block size-2 rounded-full" style={{ background: level.color }} />
                    <SignalIcon level={level.key} className="size-3.5" />
                    {s?.active ? `${level.label} link` : "Too far from router"}
                    <span className="tabular-nums text-neutral-400">{Math.round(s?.backhaul ?? -120)} dBm</span>
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={`Remove extender ${i + 1}`}
                    onClick={() => p.onRemoveExtender(e.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {p.scaleCard}

      <details className="group rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer select-none font-medium text-neutral-700">How it works</summary>
        <div className="mt-3 space-y-4">
          <p className="text-xs leading-relaxed text-neutral-500">
            Nest estimates signal with a standard indoor model: signal fades with distance and loses some dB through
            each wall it crosses. Wall losses are typical values for whole walls as built (brick or block includes
            its plaster), drawn from ITU-R P.2040, NIST measurements and Wi-Fi planning guides. Real walls vary
            by about ±5 dB with thickness, moisture and what&apos;s inside them. Reflections, furniture, interference and your specific router
            aren&apos;t modelled, so treat the map as a comparison between placements rather than an exact
            measurement.
          </p>
        </div>
      </details>
    </div>
  );
}
