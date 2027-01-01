import { MARK_COLORS, type MarkColor } from "../types/bookMark";

const KEY = "ollie-reader-mark-color";

export function readMarkColor(): MarkColor {
  try {
    const saved = localStorage.getItem(KEY);
    return MARK_COLORS.find((color) => color === saved) ?? MARK_COLORS[0];
  } catch {
    return MARK_COLORS[0];
  }
}

export function writeMarkColor(color: MarkColor): void {
  try {
    localStorage.setItem(KEY, color);
  } catch {
    // Private browsing: the choice lasts until the next highlight.
  }
}
