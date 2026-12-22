/** Length units people can enter distances in. "ftin" = feet + inches (e.g. 12' 6"). */
export type LengthUnit = "m" | "ft" | "in" | "ftin";

export const LENGTH_UNITS: { id: LengthUnit; label: string; name: string }[] = [
  { id: "m", label: "m", name: "Meters" },
  { id: "ft", label: "ft", name: "Feet" },
  { id: "in", label: "in", name: "Inches" },
  { id: "ftin", label: "ft + in", name: "Feet and inches" },
];

export const isLengthUnit = (v: unknown): v is LengthUnit => v === "m" || v === "ft" || v === "in" || v === "ftin";

const M_PER_FT = 0.3048;
const M_PER_IN = 0.0254;

/** Imperial by default for locales that still measure homes in feet. */
export function defaultLengthUnit(): LengthUnit {
  const lang = typeof navigator !== "undefined" ? navigator.language : "";
  return /^en-(US|LR)$|^my\b/i.test(lang) ? "ftin" : "m";
}

/**
 * Convert an entered distance to meters. `main` is the value in the chosen
 * unit (feet for "ftin"); `inches` is only used for "ftin".
 */
export function toMeters(unit: LengthUnit, main: number, inches = 0): number {
  switch (unit) {
    case "m":
      return main;
    case "ft":
      return main * M_PER_FT;
    case "in":
      return main * M_PER_IN;
    case "ftin":
      return main * M_PER_FT + inches * M_PER_IN;
  }
}

/** Split meters into input-field values for the given unit (for pre-filling). */
export function fromMeters(meters: number, unit: LengthUnit): { main: string; inches: string } {
  const trim = (n: number, digits: number) => String(Number(n.toFixed(digits)));
  switch (unit) {
    case "m":
      return { main: trim(meters, 2), inches: "" };
    case "ft":
      return { main: trim(meters / M_PER_FT, 1), inches: "" };
    case "in":
      return { main: trim(meters / M_PER_IN, 0), inches: "" };
    case "ftin": {
      const total = Math.round(meters / M_PER_IN);
      return { main: String(Math.floor(total / 12)), inches: String(total % 12) };
    }
  }
}

/** Human-readable length, e.g. "4.2 m", "13.8 ft", "166 in", "13' 10"". */
export function formatLength(meters: number, unit: LengthUnit): string {
  if (!Number.isFinite(meters)) return "–";
  switch (unit) {
    case "m":
      return `${meters < 100 ? meters.toFixed(1) : Math.round(meters)} m`;
    case "ft": {
      const ft = meters / M_PER_FT;
      return `${ft < 100 ? ft.toFixed(1) : Math.round(ft)} ft`;
    }
    case "in":
      return `${Math.round(meters / M_PER_IN)} in`;
    case "ftin": {
      const total = Math.round(meters / M_PER_IN);
      const ft = Math.floor(total / 12);
      const inch = total % 12;
      return ft === 0 ? `${inch}"` : `${ft}' ${inch}"`;
    }
  }
}

/** Format a width × height pair compactly, e.g. "12.0 × 8.5 m" or "39' 4" × 27' 11"". */
export function formatArea(widthM: number, heightM: number, unit: LengthUnit): string {
  if (unit === "m" || unit === "ft") {
    const [w, h] = [formatLength(widthM, unit), formatLength(heightM, unit)];
    return `${w.replace(/ (m|ft)$/, "")} × ${h}`;
  }
  return `${formatLength(widthM, unit)} × ${formatLength(heightM, unit)}`;
}
