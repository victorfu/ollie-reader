import { describe, expect, it } from "vitest";
import { LEVELS } from "../data/levels";
import { SHOP_CHALLENGE } from "../data/shopChallenge";
import { DEN_MOUTH } from "../engine/path";
import { compileLevel, createBattle, stepSimulation } from "../engine/simulation";
import { coveredLength } from "../engine/scouting";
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
      const dx = x - Math.max(0, entry.x - DEN_MOUTH.x);
      const dy = y - Math.max(0, entry.y - DEN_MOUTH.y);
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

describe("cave entrances", () => {
  it.each([...LEVELS, SHOP_CHALLENGE])("starts both ground and air units inside every $id cave", spec => {
    const level = compileLevel(spec);
    for (const [pathIndex, entry] of getPathEntries(level).entries()) {
      const start = spec.paths[pathIndex][0];
      const mouth = {
        x: start.x < 0 ? DEN_MOUTH.x : start.x,
        y: start.y < 0 ? DEN_MOUTH.y : start.y,
      };
      expect(entry.x).toBeCloseTo(mouth.x);
      expect(entry.y).toBeCloseTo(mouth.y);
      expect(level.flightPaths[pathIndex].points[0]).toEqual({ x: entry.x, y: entry.y });
      const state = createBattle(level, 1);
      state.phase = "wave";
      state.spawnQueue = [
        { kind: "gumdrop", pathIndex, atMs: 0 },
        { kind: "frosting-ghost", pathIndex, atMs: 0 },
      ];
      stepSimulation(state, level, [], 1);
      expect(state.enemies).toHaveLength(2);
      for (const enemy of state.enemies) {
        expect(Math.hypot(enemy.x - mouth.x, enemy.y - mouth.y)).toBeLessThan(0.1);
      }
    }
  });

  it("does not count the hidden approach when scouting a tower at the cave", () => {
    const level = compileLevel(LEVELS[0]);
    expect(coveredLength(level.paths[0], { x: 50, y: 90 }, 100)).toBeCloseTo(100);
  });
});
