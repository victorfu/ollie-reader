import { describe, expect, it } from "vitest";
import { HEIGHT, WIDTH } from "../constants";
import { ENEMIES } from "../data/enemies";
import { LEVELS } from "../data/levels";
import { compilePath } from "../engine/path";
import { compileLevel } from "../engine/simulation";
import {
  CHEVRON_COUNT,
  ENTRANCE_COLOR,
  FLIGHT_ROUTE_COLOR,
  drawDirectionChevrons,
  drawEntranceMarker,
  drawFlightRoutes,
  drawGoalMarker,
  findPathEntry,
  flyingPathIndices,
  getPathEntries,
  sampleInto,
} from "./pathMarkers";
import { createRecordingContext } from "./recordingContext";

describe("findPathEntry", () => {
  it("puts the marker where the path enters the canvas, not at the off-screen start", () => {
    const path = compilePath([
      { x: -60, y: 90 },
      { x: 1150, y: 90 },
    ]);
    const entry = findPathEntry(path);

    // 起點在 x = -60（畫布外）；標記要在畫布裡面，而且離邊緣夠遠不會被切到。
    expect(entry.x).toBeGreaterThan(20);
    expect(entry.x).toBeLessThan(80);
    expect(entry.y).toBe(90);
    expect(entry.angle).toBeCloseTo(0);
    expect(entry.distance).toBeCloseTo(60 + entry.x);
  });

  it("follows the direction of travel at the entrance", () => {
    const fromTop = findPathEntry(
      compilePath([
        { x: 400, y: -80 },
        { x: 400, y: 500 },
      ]),
    );
    expect(fromTop.angle).toBeCloseTo(Math.PI / 2);
    expect(fromTop.y).toBeGreaterThan(20);

    const fromRight = findPathEntry(
      compilePath([
        { x: WIDTH + 60, y: 300 },
        { x: 100, y: 300 },
      ]),
    );
    expect(Math.abs(fromRight.angle)).toBeCloseTo(Math.PI);
    expect(fromRight.x).toBeLessThan(WIDTH - 20);
  });

  it("handles a path whose first corner is still off-canvas", () => {
    const entry = findPathEntry(
      compilePath([
        { x: -200, y: -50 },
        { x: -100, y: 300 },
        { x: 600, y: 300 },
      ]),
    );
    expect(entry.y).toBeCloseTo(300);
    expect(entry.x).toBeGreaterThan(0);
  });

  it("starts at the beginning when the path already starts on canvas", () => {
    const entry = findPathEntry(
      compilePath([
        { x: 200, y: 200 },
        { x: 600, y: 200 },
      ]),
    );
    expect(entry.x).toBeGreaterThanOrEqual(200);
    expect(entry.x).toBeLessThan(260);
  });

  it("gives every path on every map a fully visible entrance", () => {
    for (const spec of LEVELS) {
      const level = compileLevel(spec);
      const entries = getPathEntries(level);
      expect(entries).toHaveLength(level.paths.length);
      for (const entry of entries) {
        expect(entry.x, spec.id).toBeGreaterThanOrEqual(20);
        expect(entry.x, spec.id).toBeLessThanOrEqual(WIDTH - 20);
        expect(entry.y, spec.id).toBeGreaterThanOrEqual(20);
        expect(entry.y, spec.id).toBeLessThanOrEqual(HEIGHT - 20);
      }
      // 每幀都會問，結果要是同一份而不是重算。
      expect(getPathEntries(level)).toBe(entries);
    }
  });
});

describe("sampleInto", () => {
  it("matches the path and reports the heading without allocating", () => {
    const path = compilePath([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]);
    const out = { x: 0, y: 0, angle: 0 };

    sampleInto(out, path, 50);
    expect(out).toEqual({ x: 50, y: 0, angle: 0 });
    sampleInto(out, path, 150);
    expect(out.x).toBe(100);
    expect(out.y).toBe(50);
    expect(out.angle).toBeCloseTo(Math.PI / 2);
    sampleInto(out, path, 9999);
    expect(out.y).toBe(100);
  });
});

describe("entrance and direction markers", () => {
  const level = compileLevel(LEVELS[0]);
  const entry = getPathEntries(level)[0];

  it("draws a gate and an arrow at the entrance", () => {
    const ctx = createRecordingContext();
    drawEntranceMarker(ctx, entry);

    expect(ctx.argsOf("translate")[0]).toEqual([entry.x, entry.y]);
    expect(ctx.argsOf("rotate")[0]).toEqual([entry.angle]);
    expect(ctx.fills()).toContain(ENTRANCE_COLOR);
    expect(ctx.strokes()).toContain(ENTRANCE_COLOR);
  });

  it("lays chevrons along the first stretch, pointing the way the path goes", () => {
    const ctx = createRecordingContext();
    drawDirectionChevrons(ctx, level.paths[0], entry, 0, false);

    const tips = ctx.argsOf("lineTo").filter((_, index) => index % 2 === 0);
    expect(tips).toHaveLength(CHEVRON_COUNT);
    // 第一關開頭往右走：箭頭尖端一個比一個靠右，而且都在入口後面。
    const xs = tips.map((args) => args[0] as number);
    expect(xs[0]).toBeGreaterThan(entry.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    // Keep the direction cue clear of the cave and local to its mouth.
    expect(xs[0]).toBeGreaterThan(91);
    expect(xs[xs.length - 1] - entry.x).toBeLessThan(100);
    expect(xs[xs.length - 1] - xs[0]).toBeLessThan(24);
    for (const [x, y] of tips as number[][]) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(WIDTH);
      expect(y).toBe(entry.y);
    }
  });

  it("flows over time, and holds still under reduced motion", () => {
    const at = (timeMs: number, reducedMotion: boolean) => {
      const ctx = createRecordingContext();
      drawDirectionChevrons(ctx, level.paths[0], entry, timeMs, reducedMotion);
      return ctx.signature();
    };

    expect(at(300, false)).not.toBe(at(0, false));
    expect(at(300, true)).toBe(at(0, true));
    expect(at(12_345, true)).toBe(at(0, true));
  });

  it("marks the end of the path", () => {
    const ctx = createRecordingContext();
    const end = level.paths[0].points[level.paths[0].points.length - 1];
    drawGoalMarker(ctx, end);

    expect(ctx.argsOf("translate")[0]).toEqual([end.x, end.y]);
    expect(ctx.fills().length).toBeGreaterThan(0);
    expect(ctx.strokes().length).toBeGreaterThan(0);
  });
});

describe("flight routes", () => {
  const withFlyers = LEVELS.map(compileLevel).find((level) =>
    level.spec.waves.some((wave) =>
      wave.groups.some((group) => ENEMIES[group.kind].flying),
    ),
  );

  it("finds which paths the flying enemies of a wave use", () => {
    expect(withFlyers, "沒有任何一關有飛行怪").toBeDefined();
    const level = withFlyers!;

    level.spec.waves.forEach((wave, waveIndex) => {
      const expected = [
        ...new Set(
          wave.groups
            .filter((group) => ENEMIES[group.kind].flying)
            .map((group) => group.pathIndex ?? 0),
        ),
      ].sort();
      expect([...flyingPathIndices(level, waveIndex)].sort()).toEqual(expected);
    });

    // 快取：同一波問兩次拿到同一個陣列。
    expect(flyingPathIndices(level, 0)).toBe(flyingPathIndices(level, 0));
    expect(flyingPathIndices(level, 999)).toEqual([]);
  });

  it("draws the engine's own flight path as a dashed line", () => {
    const level = withFlyers!;
    const ctx = createRecordingContext();
    drawFlightRoutes(ctx, level, [0], 0.6);

    const route = level.flightPaths[0].points;
    expect(ctx.argsOf("moveTo")[0]).toEqual([route[0].x, route[0].y]);
    expect(ctx.argsOf("lineTo")[0]).toEqual([route[1].x, route[1].y]);
    expect(ctx.strokes()).toContain(FLIGHT_ROUTE_COLOR);
    // 虛線畫完要還原，不然後面所有的線都變虛線。
    const dashes = ctx.argsOf("setLineDash");
    expect((dashes[0][0] as number[]).length).toBeGreaterThan(0);
    expect(dashes[dashes.length - 1][0]).toEqual([]);
  });

  it("draws nothing when the wave has no flying enemies", () => {
    const ctx = createRecordingContext();
    drawFlightRoutes(ctx, withFlyers!, [], 0.6);
    expect(ctx.log).toHaveLength(0);
  });
});
