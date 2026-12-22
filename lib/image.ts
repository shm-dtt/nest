import type { BackgroundImage } from "@/types";
import { WORLD } from "@/utils/constants";

const MAX_STORED_DIM = 1600;
const PADDING = 32;

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn't read that image. Try a PNG or JPG."));
    img.src = src;
  });
}

/**
 * Read an uploaded file, downscale it so it fits comfortably in localStorage,
 * and place it centered on the canvas.
 */
export async function prepareFloorPlanImage(file: File): Promise<{ image: BackgroundImage; element: HTMLImageElement }> {
  if (!file.type.startsWith("image/")) {
    throw new Error("That file isn't an image. Upload a PNG, JPG or screenshot of your floor plan.");
  }
  const url = URL.createObjectURL(file);
  try {
    const original = await loadImage(url);
    const scale = Math.min(1, MAX_STORED_DIM / Math.max(original.naturalWidth, original.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(original.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(original.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Your browser couldn't process the image.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(original, 0, 0, canvas.width, canvas.height);
    const src = canvas.toDataURL("image/jpeg", 0.9);
    const element = await loadImage(src);

    const fit = Math.min(
      (WORLD.width - PADDING * 2) / element.naturalWidth,
      (WORLD.height - PADDING * 2) / element.naturalHeight
    );
    const width = element.naturalWidth * fit;
    const height = element.naturalHeight * fit;
    return {
      element,
      image: { src, width, height, x: (WORLD.width - width) / 2, y: (WORLD.height - height) / 2 },
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
