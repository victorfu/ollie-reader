import { expect, it } from "vitest";
import { LEVELS } from "../data/levels";
import { compileLevel } from "../engine/simulation";
import { adjacentSlot } from "./slotNavigation";

it.each(LEVELS)("can reach every spot in $id with arrow keys", level => {
  const { slots } = compileLevel(level);
  for (const start of slots) {
    const seen = new Set([start]);
    for (const slot of seen) {
      for (const key of ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"]) {
        seen.add(adjacentSlot(slots, slot, key));
      }
    }
    expect(slots.filter(s => !seen.has(s)).map(s => s.id), start.id).toEqual([]);
  }
});
