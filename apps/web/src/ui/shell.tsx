import { createContext, useContext } from "react";
import { useL } from "../i18n";
import { sphereMode, usePulse } from "../pulse";
import type { SphereMode } from "./Sphere";

/** Действия оболочки, доступные страницам: открыть чат с Шефом. */
export const ShellCtx = createContext<{ openChat: () => void }>({ openChat: () => {} });
export const useShell = () => useContext(ShellCtx);

/** Режим сферы и его подпись для скринридера — из реальных данных /v1/pulse. */
export function useSphereLabel() {
  const L = useL();
  const { pulse } = usePulse();
  const mode = sphereMode(pulse);
  const label: Record<SphereMode, string> = {
    idle: L.sphere.idle, thinking: L.sphere.thinking, proposing: L.sphere.proposing,
    waiting: L.sphere.waiting(pulse?.waiting ?? 0), alarm: L.sphere.alarm, off: L.sphere.off(pulse?.chief.reason ?? ""),
  };
  return { mode, label: label[mode] };
}
