"use client";

import { useEffect, useState } from "react";

/** Loads a data/URL source into an HTMLImageElement (null until loaded). */
export function useHtmlImage(src: string | null | undefined) {
  const [loaded, setLoaded] = useState<{ src: string; img: HTMLImageElement } | null>(null);
  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    const img = new window.Image();
    img.onload = () => {
      if (!cancelled) setLoaded({ src, img });
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);
  return src && loaded?.src === src ? loaded.img : null;
}
