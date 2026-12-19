import type { TowerSlot } from "../types";

const directions = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
} as const;

// Prefer the next spot in the same row/column. A shallow diagonal is fine,
// but a nearly perpendicular move shouldn't win just because it's close.
export function adjacentSlot(slots: readonly TowerSlot[], from: TowerSlot, key: string) {
  if (!Object.hasOwn(directions, key)) return from;
  const [dx, dy] = directions[key as keyof typeof directions];
  let best = from;
  let bestScore = Infinity;
  for (const slot of slots) {
    const x = slot.x - from.x;
    const y = slot.y - from.y;
    const forward = x * dx + y * dy;
    const across = Math.abs(x * dy - y * dx);
    if (forward <= 0 || across > forward * 1.5) continue;
    const score = Math.hypot(forward, across) + 0.55 * across;
    if (score < bestScore) {
      bestScore = score;
      best = slot;
    }
  }
  return best;
}
