import { describe, expect, it } from "vitest";
import { STEP_MS } from "../constants";
import { CHARACTERS } from "../data/characters";
import {
  ARCHETYPE_BY_ELEMENT,
  ATTACK_STYLE_BY_ARCHETYPE,
} from "../data/elements";
import { LEVELS } from "../data/levels";
import {
  compileLevel,
  createBattle,
  getTowerStatsAtSlot,
  stepSimulation,
} from "../engine/simulation";
import type { AttackStyle, Projectile, TowerArchetype } from "../types";
import { createRecordingContext } from "./recordingContext";
import {
  BUFF_COLOR,
  IMPACT_ART,
  IMPACT_FROM,
  MUZZLE_ART,
  PIP_COLOR,
  SPEC_STAR_COLOR,
  createBuffTracker,
  drawBuffMark,
  drawImpact,
  drawLevelPips,
  drawMuzzle,
} from "./towerFx";

const STYLES = Object.values(ATTACK_STYLE_BY_ARCHETYPE) as AttackStyle[];
/** 會開火的打法（應援塔不攻擊）。 */
const FIRING = STYLES.filter((style) => style !== "aura");
/** 有飛行道具的打法。 */
const PROJECTILE_STYLES: AttackStyle[] = [
  "bolt",
  "syrupBlob",
  "note",
  "mortar",
  "shard",
];

function characterOf(archetype: TowerArchetype) {
  const found = CHARACTERS.find(
    (pet) => ARCHETYPE_BY_ELEMENT[pet.elements[0]] === archetype,
  );
  expect(found, `沒有 ${archetype} 的角色`).toBeDefined();
  return found!;
}

describe("level pips", () => {
  const pips = (level: number) => {
    const ctx = createRecordingContext();
    drawLevelPips(ctx, level);
    const lit = ctx.log.filter(
      (call) => call.name === "arc" && call.fillStyle === PIP_COLOR,
    ).length;
    return { ctx, lit };
  };

  it("lights one pip per level", () => {
    expect(pips(1).lit).toBe(1);
    expect(pips(2).lit).toBe(2);
    expect(pips(3).lit).toBe(3);
  });

  it("shows the empty pips too, so there is visibly room to upgrade", () => {
    const arcs = (level: number) =>
      pips(level).ctx.calls.filter((call) => call.startsWith("arc(")).length;
    expect(arcs(1)).toBe(3);
    expect(arcs(2)).toBe(3);
    expect(arcs(3)).toBe(3);
  });

  it("adds a star for a specialised (level 4) tower", () => {
    expect(pips(3).ctx.fills()).not.toContain(SPEC_STAR_COLOR);
    const four = pips(4);
    expect(four.lit).toBe(3);
    expect(four.ctx.fills()).toContain(SPEC_STAR_COLOR);
  });
});

describe("muzzle effects", () => {
  it("has an entry for every attack style", () => {
    expect(Object.keys(MUZZLE_ART).sort()).toEqual([...STYLES].sort());
    expect(Object.keys(IMPACT_ART).sort()).toEqual([...STYLES].sort());
  });

  it("looks different for every archetype that fires", () => {
    const signatures = new Set<string>();
    for (const style of FIRING) {
      const ctx = createRecordingContext();
      // 同一個顏色：差異只能來自形狀。
      drawMuzzle(ctx, style, "#123456", 60);
      expect(ctx.log.length, `${style} 沒有開火特效`).toBeGreaterThan(2);
      signatures.add(ctx.signature());
    }
    expect(signatures.size).toBe(FIRING.length);
  });

  it("only shows while the tower is recoiling and resets the alpha", () => {
    const idle = createRecordingContext();
    drawMuzzle(idle, "bolt", "#123456", 0);
    expect(idle.log).toHaveLength(0);

    const firing = createRecordingContext();
    drawMuzzle(firing, "bolt", "#123456", 120);
    expect(firing.log.length).toBeGreaterThan(0);
    expect(firing.globalAlpha).toBe(1);
  });

  it("draws nothing for the cheer tower, which never fires", () => {
    const ctx = createRecordingContext();
    drawMuzzle(ctx, "aura", "#123456", 120);
    expect(ctx.log).toHaveLength(0);
  });
});

describe("impact effects", () => {
  const projectile = (style: AttackStyle, progress: number): Projectile => ({
    uid: 1,
    style,
    x: 100,
    y: 100,
    targetX: 300,
    targetY: 220,
    progress,
    speed: 400,
    color: "#123456",
    radius: 5,
    arc: 0,
  });

  it("appears at the target only as the shot lands", () => {
    const early = createRecordingContext();
    drawImpact(early, projectile("bolt", IMPACT_FROM - 0.1));
    expect(early.log).toHaveLength(0);

    const landing = createRecordingContext();
    drawImpact(landing, projectile("bolt", 0.95));
    expect(landing.argsOf("translate")[0]).toEqual([300, 220]);
    expect(landing.calls.filter((call) => call.startsWith("save")).length).toBe(
      landing.calls.filter((call) => call.startsWith("restore")).length,
    );
  });

  it("looks different for every projectile style", () => {
    const signatures = new Set<string>();
    for (const style of PROJECTILE_STYLES) {
      const ctx = createRecordingContext();
      drawImpact(ctx, projectile(style, 0.9));
      expect(ctx.log.length, `${style} 沒有命中特效`).toBeGreaterThan(4);
      signatures.add(ctx.signature());
    }
    expect(signatures.size).toBe(PROJECTILE_STYLES.length);
  });
});

describe("cheer buff", () => {
  const level = compileLevel(LEVELS[0]);
  const cheer = characterOf("cheer");
  const shooter = characterOf("rapid");

  /** 以某個塔位為準，找出應援射程內 / 外的其他塔位。 */
  function slotsAround(originId: string) {
    const origin = level.slotById.get(originId)!;
    const range = getTowerStatsAtSlot(level, originId, cheer, 1).range;
    const others = level.slots.filter((slot) => slot.id !== originId);
    const distance = (slot: { x: number; y: number }) =>
      Math.hypot(slot.x - origin.x, slot.y - origin.y);
    return {
      near: others.find((slot) => distance(slot) <= range),
      far: others.find((slot) => distance(slot) > range),
    };
  }

  const originId =
    level.slots.find((slot) => {
      const around = slotsAround(slot.id);
      return around.near && around.far;
    })?.id ?? "";

  function battleWith(...placements: [string, string][]) {
    const state = createBattle(level, 1);
    state.frosting = 99_999;
    stepSimulation(
      state,
      level,
      placements.map(([slotId, characterId]) => ({
        kind: "placeTower" as const,
        slotId,
        characterId,
      })),
      0,
    );
    expect(state.towers).toHaveLength(placements.length);
    return state;
  }

  it("marks towers inside a cheer tower's range, and only those", () => {
    expect(originId).not.toBe("");
    const { near, far } = slotsAround(originId);
    const state = battleWith(
      [originId, cheer.id],
      [near!.id, shooter.id],
      [far!.id, shooter.id],
    );

    const buffed = createBuffTracker().update(state, level);
    expect(buffed.has(near!.id)).toBe(true);
    expect(buffed.has(far!.id)).toBe(false);
    // 應援塔不會加到自己。
    expect(buffed.has(originId)).toBe(false);
  });

  it("marks nobody when there is no cheer tower", () => {
    const { near } = slotsAround(originId);
    const state = battleWith([originId, shooter.id], [near!.id, shooter.id]);
    expect(createBuffTracker().update(state, level).size).toBe(0);
  });

  it("only recomputes when the towers change, not every frame", () => {
    const { near, far } = slotsAround(originId);
    const state = battleWith([originId, cheer.id], [near!.id, shooter.id]);
    const tracker = createBuffTracker();

    for (let frame = 0; frame < 10; frame += 1) {
      stepSimulation(state, level, [], STEP_MS);
      tracker.update(state, level);
    }
    expect(tracker.recomputes).toBe(1);

    stepSimulation(
      state,
      level,
      [{ kind: "sellTower", slotId: originId }],
      0,
    );
    expect(tracker.update(state, level).size).toBe(0);
    expect(tracker.recomputes).toBe(2);

    stepSimulation(
      state,
      level,
      [{ kind: "placeTower", slotId: far!.id, characterId: shooter.id }],
      0,
    );
    tracker.update(state, level);
    expect(tracker.recomputes).toBe(3);
  });

  it("draws a ring and a badge, and holds still under reduced motion", () => {
    const at = (timeMs: number, reducedMotion: boolean) => {
      const ctx = createRecordingContext();
      drawBuffMark(ctx, timeMs, reducedMotion);
      return ctx;
    };

    expect(at(0, false).strokes()).toContain(BUFF_COLOR);
    expect(at(0, false).fills()).toContain(BUFF_COLOR);
    expect(at(250, false).signature()).not.toBe(at(0, false).signature());
    expect(at(250, true).signature()).toBe(at(0, true).signature());
  });
});
