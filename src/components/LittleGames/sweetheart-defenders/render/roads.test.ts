import { describe, expect, it } from "vitest";
import { LEVELS } from "../data/levels";
import { compileLevel } from "../engine/simulation";
import { getPathEntries } from "./pathMarkers";
import { createRecordingContext } from "./recordingContext";
import { drawPaths } from "./roads";

describe("painted roads", () => {
  it.each(LEVELS)("keeps the first cross-section underneath each $id entrance", (spec) => {
    const level = compileLevel(spec);
    const ctx = createRecordingContext();
    drawPaths(ctx, level, true);
    const starts = ctx.argsOf("moveTo");
    for (const [i, entry] of getPathEntries(level).entries()) {
      const [x, y] = starts[i] as number[];
      const dx = x - Math.max(0, entry.x - 44);
      const dy = y - Math.max(0, entry.y - 61);
      expect(dx).toBeGreaterThan(10);
      expect(dx).toBeLessThan(81);
      expect(dy).toBeGreaterThan(28);
      expect(dy).toBeLessThan(81);
    }
    expect(ctx.log.every(call => call.args.every(Number.isFinite))).toBe(true);
  });

  it("keeps the same banks and gravel when the canvas is rebuilt", () => {
    const level = compileLevel(LEVELS[1]);
    const draw = () => {
      const ctx = createRecordingContext();
      drawPaths(ctx, level, true);
      return ctx.signature();
    };
    expect(draw()).toEqual(draw());
  });
});
