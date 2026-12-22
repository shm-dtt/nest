"use client";

import type { Coverage } from "@/lib/signal";
import { SIGNAL_LEVELS } from "@/utils/constants";
import { SignalIcon } from "./SignalIcon";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const pct = (v: number) => (v > 0 && v < 0.005 ? "<1%" : `${Math.round(v * 100)}%`);

/**
 * Hero number (share of the home with strong signal), a stacked bar of every
 * quality band, and a legend that doubles as the data table.
 */
export function CoverageCard({ coverage }: { coverage: Coverage }) {
  const strong = coverage.shares[0] ?? 0;
  const usable = (coverage.shares[0] ?? 0) + (coverage.shares[1] ?? 0);
  return (
    <section aria-label="Coverage" className="space-y-3">
      <div>
        <div className="flex items-baseline gap-2">
          <span className="text-3xl font-semibold tabular-nums tracking-tight text-neutral-900">{pct(strong)}</span>
          <span className="text-sm text-neutral-600">of your home has strong signal</span>
        </div>
        <p className="mt-0.5 text-xs text-neutral-500">
          {pct(usable)} is usable for browsing or better · average {Math.round(coverage.average)} dBm
        </p>
      </div>

      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded" role="img" aria-label="Coverage by signal quality">
        {SIGNAL_LEVELS.map((l, i) =>
          coverage.shares[i] > 0 ? (
            <Tooltip key={l.key}>
              <TooltipTrigger asChild>
                <div
                  className="h-full first:rounded-l last:rounded-r"
                  style={{ width: pct(coverage.shares[i]), background: l.color, minWidth: 3 }}
                />
              </TooltipTrigger>
              <TooltipContent>
                {l.label}: {pct(coverage.shares[i])} of floor area
              </TooltipContent>
            </Tooltip>
          ) : null
        )}
      </div>

      <table className="w-full text-xs">
        <caption className="sr-only">Share of floor area by signal quality</caption>
        <tbody>
          {SIGNAL_LEVELS.map((l, i) => (
            <tr key={l.key} className="border-b border-neutral-100 last:border-0">
              <td className="py-1.5 pr-2">
                <span className="flex items-center gap-2">
                  <span className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: l.color }} />
                  <SignalIcon level={l.key} className="size-3.5 shrink-0 text-neutral-500" />
                  <span className="font-medium text-neutral-800">{l.label}</span>
                </span>
              </td>
              <td className="py-1.5 pr-2 text-neutral-500">
                {Number.isFinite(l.min) ? `≥ ${l.min}` : `< ${SIGNAL_LEVELS[i - 1].min}`} dBm
              </td>
              <td className="py-1.5 text-right font-medium tabular-nums text-neutral-800">{pct(coverage.shares[i])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[11px] leading-snug text-neutral-500">
        {SIGNAL_LEVELS.map((l) => `${l.label}: ${l.hint.toLowerCase()}`).join(" · ")}
      </p>
    </section>
  );
}
