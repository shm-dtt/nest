import { Wifi, WifiHigh, WifiLow, WifiOff } from "lucide-react";
import type { SignalLevel } from "@/utils/constants";

const ICONS = { strong: Wifi, fair: WifiHigh, weak: WifiLow, dead: WifiOff } as const;

/** Status icon paired with every signal color, so meaning never relies on color alone. */
export function SignalIcon({ level, className }: { level: SignalLevel["key"]; className?: string }) {
  const Icon = ICONS[level];
  return <Icon className={className} aria-hidden />;
}
