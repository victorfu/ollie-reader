import { describe, expect, it } from "vitest";
import { LEVELS } from "../data/levels";
import {
  OVEN_VENT_INTERVAL_MS,
  compileLevel,
  createBattle,
  stepSimulation,
} from "../engine/simulation";
import type { BattleState, LevelSpec, SceneZone, ZoneKind } from "../types";
import { createRecordingContext } from "./recordingContext";
import {
  POOL_ACTIVE_COLOR,
  VENT_COLOR,
  VENT_GLOW_COLOR,
  ZONE_ART,
  drawAnimatedProps,
  drawStaticProps,
  drawZoneBases,
  drawZones,
} from "./scene";

/** 第一關的路線與塔位，換上指定的地形區。 */
function levelWith(zones: SceneZone[]) {
  const spec: LevelSpec = { ...LEVELS[0], zones };
  return compileLevel(spec);
}

const ZONE_KINDS: ZoneKind[] = ["sugarPool", "ovenVent"];

describe("zone art", () => {
  it("has a look for every zone kind used by any level", () => {
    for (const spec of LEVELS) {
      for (const zone of spec.zones ?? []) {
        expect(ZONE_ART[zone.kind], `${spec.id}: ${zone.kind}`).toBeDefined();
      }
    }
    expect(Object.keys(ZONE_ART).sort()).toEqual([...ZONE_KINDS].sort());
  });

  it("gives each kind a distinct base that shows its whole area of effect", () => {
    const signatures = new Set<string>();
    for (const kind of ZONE_KINDS) {
      const ctx = createRecordingContext();
      drawZoneBases(ctx, [{ kind, x: 400, y: 300, radius: 90 }]);

      expect(ctx.argsOf("translate")[0]).toEqual([400, 300]);
      expect(ctx.fills().length).toBeGreaterThan(1);
      // 外框是實線：虛線在這個遊戲裡是 UI（塔位、射程）專用的語彙。
      expect(ctx.argsOf("setLineDash")).toHaveLength(0);
      // 畫到的最遠處大致等於判定半徑——圈多大，效果就多大。
      const reach = Math.max(
        ...ctx.log
          .filter((call) => call.name === "arc" || call.name === "lineTo")
          .map((call) =>
            call.name === "arc"
              ? Math.hypot(call.args[0] as number, call.args[1] as number) +
                (call.args[2] as number)
              : Math.hypot(call.args[0] as number, call.args[1] as number),
          ),
      );
      expect(reach).toBeGreaterThanOrEqual(90 * 0.9);
      expect(reach).toBeLessThanOrEqual(90 * 1.3);

      signatures.add(ctx.signature());
    }
    expect(signatures.size).toBe(ZONE_KINDS.length);
  });

  it("creates no gradients", () => {
    const level = levelWith([
      { kind: "sugarPool", x: 400, y: 300, radius: 90 },
      { kind: "ovenVent", x: 700, y: 300, radius: 80 },
    ]);
    const state: BattleState = { ...createBattle(level, 1), phase: "wave" };
    const ctx = createRecordingContext();
    drawZoneBases(ctx, level.spec.zones!);
    drawZones(ctx, level, state, false);
    expect(ctx.calls.some((call) => call.startsWith("create"))).toBe(false);
  });
});

describe("sugar pool", () => {
  it("lights up once a tower stands inside it", () => {
    const base = compileLevel(LEVELS[0]);
    const pooledSlotId = [...base.rangeBonusBySlot.keys()][0];
    expect(pooledSlotId).toBeDefined();

    const state = createBattle(base, 1);
    const empty = createRecordingContext();
    drawZones(empty, base, state, false);
    expect(empty.strokes()).not.toContain(POOL_ACTIVE_COLOR);

    stepSimulation(
      state,
      base,
      [{ kind: "placeTower", slotId: pooledSlotId, characterId: "shiro" }],
      0,
    );
    expect(state.towers).toHaveLength(1);
    const used = createRecordingContext();
    drawZones(used, base, state, false);
    expect(used.strokes()).toContain(POOL_ACTIVE_COLOR);
  });

  it("stops twinkling under reduced motion", () => {
    const level = compileLevel(LEVELS[0]);
    const at = (timeMs: number, reducedMotion: boolean) => {
      const ctx = createRecordingContext();
      drawZones(ctx, level, { ...createBattle(level, 1), timeMs }, reducedMotion);
      return ctx.signature();
    };
    expect(at(900, false)).not.toBe(at(0, false));
    expect(at(900, true)).toBe(at(0, true));
  });
});

describe("oven vent", () => {
  const level = levelWith([{ kind: "ovenVent", x: 500, y: 300, radius: 80 }]);
  const draw = (patch: Partial<BattleState>) => {
    const ctx = createRecordingContext();
    drawZones(ctx, level, { ...createBattle(level, 1), ...patch }, false);
    return ctx;
  };
  const countdown = (ctx: ReturnType<typeof draw>) => {
    const arc = ctx.log.find(
      (call) => call.name === "arc" && call.strokeStyle === VENT_COLOR,
    );
    return arc ? (arc.args[4] as number) - (arc.args[3] as number) : 0;
  };

  it("is asleep during prep: no countdown, no flame", () => {
    const ctx = draw({ phase: "prep" });
    expect(ctx.calls).toEqual(["save(0)", "translate(2)", "restore(0)"]);
  });

  it("shows a countdown arc that fills up as the next blast approaches", () => {
    const early = draw({ phase: "wave", zoneTimers: [OVEN_VENT_INTERVAL_MS * 0.75] });
    const late = draw({ phase: "wave", zoneTimers: [OVEN_VENT_INTERVAL_MS * 0.25] });

    expect(countdown(early)).toBeCloseTo(Math.PI * 0.5);
    expect(countdown(late)).toBeCloseTo(Math.PI * 1.5);
    expect(early.fills()).toContain(VENT_GLOW_COLOR);
  });

  it("lights the whole area in the last second as a warning", () => {
    const glowArea = (ctx: ReturnType<typeof draw>) =>
      ctx.log.filter(
        (call) =>
          call.name === "arc" &&
          call.fillStyle === VENT_GLOW_COLOR &&
          call.args[2] === 80 &&
          (call.args[4] as number) - (call.args[3] as number) > 6,
      ).length;

    expect(glowArea(draw({ phase: "wave", zoneTimers: [3000] }))).toBe(0);
    expect(glowArea(draw({ phase: "wave", zoneTimers: [400] }))).toBe(1);
  });
});

describe("props", () => {
  const spec = LEVELS[0];

  it("keeps everything that never moves out of the per-frame pass", () => {
    const still = createRecordingContext();
    drawStaticProps(still, spec);
    const moving = createRecordingContext();
    drawAnimatedProps(moving, spec, 500, false);

    expect(still.log.length).toBeGreaterThan(moving.log.length * 3);
    // 每幀只畫氣球與櫻花的落瓣。
    const animated = (spec.props ?? []).filter(
      (prop) => prop.kind === "balloon" || prop.kind === "sakura",
    ).length;
    expect(moving.argsOf("save")).toHaveLength(animated);
  });

  it("freezes the balloon and petals under reduced motion", () => {
    const at = (timeMs: number, reducedMotion: boolean) => {
      const ctx = createRecordingContext();
      drawAnimatedProps(ctx, spec, timeMs, reducedMotion);
      return ctx.signature();
    };
    expect(at(700, false)).not.toBe(at(0, false));
    expect(at(700, true)).toBe(at(0, true));
  });
});
