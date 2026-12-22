"use client";

import { Check } from "lucide-react";
import type { Step } from "@/types";
import { cn } from "@/lib/utils";

export const STEPS: { id: Step; title: string; subtitle: string }[] = [
  { id: "plan", title: "Floor plan", subtitle: "Upload or start blank" },
  { id: "walls", title: "Walls", subtitle: "Review & fix" },
  { id: "wifi", title: "Wi-Fi coverage", subtitle: "Find the best spot" },
];

export function Stepper({
  step,
  onChange,
  canEnter,
}: {
  step: Step;
  onChange: (s: Step) => void;
  canEnter: (s: Step) => boolean;
}) {
  const current = STEPS.findIndex((s) => s.id === step);
  return (
    <nav aria-label="Progress">
      <ol className="flex items-center gap-1 sm:gap-2">
        {STEPS.map((s, i) => {
          const done = i < current;
          const active = i === current;
          const enabled = canEnter(s.id);
          return (
            <li key={s.id} className={cn("flex min-w-0 items-center gap-2", active ? "flex-[2_1_0%] sm:flex-1" : "flex-1")}>
              <button
                type="button"
                disabled={!enabled}
                onClick={() => onChange(s.id)}
                aria-current={active ? "step" : undefined}
                className={cn(
                  "group flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-left transition sm:gap-3 sm:px-3",
                  active ? "bg-white shadow-sm ring-1 ring-neutral-200" : "hover:bg-white/60",
                  !enabled && "cursor-not-allowed opacity-50 hover:bg-transparent"
                )}
              >
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                    active && "bg-primary text-primary-foreground",
                    done && "bg-primary/10 text-primary",
                    !active && !done && "bg-neutral-200 text-neutral-600"
                  )}
                >
                  {done ? <Check className="size-4" /> : i + 1}
                </span>
                <span className="min-w-0">
                  <span className={cn("truncate text-sm font-medium text-neutral-900", active ? "block" : "hidden sm:block")}>
                    {s.title}
                  </span>
                  <span className="hidden truncate text-xs text-neutral-500 sm:block">{s.subtitle}</span>
                </span>
              </button>
              {i < STEPS.length - 1 && <span className="hidden h-px w-6 bg-neutral-300 md:block" aria-hidden />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
