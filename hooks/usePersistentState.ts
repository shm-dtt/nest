"use client";

import { useEffect, useState } from "react";

/**
 * useState that survives reloads via localStorage. Reads synchronously on first
 * render (the simulator is client-only), and writes after every change.
 * Storage failures (quota, private mode) are ignored — the app keeps working.
 */
export function usePersistentState<T>(
  key: string,
  initial: T | (() => T),
  isValid?: (value: unknown) => value is T
) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw != null) {
        const parsed: unknown = JSON.parse(raw);
        if (!isValid || isValid(parsed)) return parsed as T;
      }
    } catch {
      /* ignore corrupt or unavailable storage */
    }
    return typeof initial === "function" ? (initial as () => T)() : initial;
  });

  useEffect(() => {
    try {
      if (value === null || value === undefined) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* quota exceeded etc. */
    }
  }, [key, value]);

  return [value, setValue] as const;
}
