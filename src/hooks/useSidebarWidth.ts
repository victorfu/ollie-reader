import { useCallback, useState } from "react";

const SIDEBAR_WIDTH_KEY = "ollie-sidebar-width";

export const MIN_SIDEBAR_WIDTH = 200;
export const MAX_SIDEBAR_WIDTH = 360;
export const DEFAULT_SIDEBAR_WIDTH = 224;

export const clampSidebarWidth = (width: number) =>
  Math.round(Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, width)));

function readWidth(): number {
  try {
    const saved = Number.parseFloat(localStorage.getItem(SIDEBAR_WIDTH_KEY) ?? "");
    if (Number.isFinite(saved)) return clampSidebarWidth(saved);
  } catch {
    // localStorage not available
  }
  return DEFAULT_SIDEBAR_WIDTH;
}

/** Width of the expanded desktop sidebar in pixels, remembered per device. */
export function useSidebarWidth() {
  const [width, setWidth] = useState(readWidth);

  const changeWidth = useCallback((next: number) => {
    const clamped = clampSidebarWidth(next);
    setWidth(clamped);
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(clamped));
    } catch {
      // localStorage not available
    }
  }, []);

  return [width, changeWidth] as const;
}
