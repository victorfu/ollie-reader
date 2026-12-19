import { describe, expect, it } from "vitest";
import { CHAPTERS } from "../data/chapters";
import { getEnemy } from "../data/enemies";
import { LEVELS } from "../data/levels";
import { STEP_MS } from "../constants";
import { compileLevel, createBattle, stepSimulation } from "./simulation";
import { inDevice, WINDUP_MS } from "./encounter";
import { snapshotBattle, parseBattleSnapshot, restoreBattle } from "./snapshot";
import { pointAtDistance } from "./path";

const chapters = LEVELS.slice(1);
const trigger = { kind: "triggerDevice" } as const;

describe.each(chapters)("$nameZh", (spec) => {
  const level = compileLevel(spec);
  const chapter = spec.chapter!;
  const plan = CHAPTERS[chapter];

  it("uses its authored formations and keeps all routes in reach", () => {
    const entries = Object.entries(plan.formations);
    expect(entries.length).toBeGreaterThanOrEqual(2);
    for (const [wave, groups] of entries) {
      expect(spec.waves[Number(wave) - 1].groups).toEqual(groups);
    }
    const state = createBattle(level, 5);
    for (const path of level.paths) {
      const point = pointAtDistance(path, plan.at * path.totalLength);
      expect(state.encounter!.centers).toContainEqual(point);
    }
  });

  it("fires on a valid target only once, then resets before the next checkpoint", () => {
    const state = createBattle(level, 9);
    stepSimulation(state, level, [trigger, { kind: "startWave" }, trigger], STEP_MS);
    expect(state.encounter!.used).toBe(false);
    const target = state.enemies[0];
    const distance = plan.at * level.paths[0].totalLength;
    Object.assign(target, state.encounter!.centers[0], { distance, hp: 2000, maxHp: 2000 });
    expect(inDevice(state.encounter!, target)).toBe(true);
    const before = state.frosting;
    stepSimulation(state, level, [trigger], 0);
    expect(state.encounter!.used).toBe(true);
    expect(target.hp).toBeLessThan(2000);
    const hp = target.hp;
    stepSimulation(state, level, [trigger], 0);
    expect(target.hp).toBe(hp);
    if (chapter === "stockroom-loop") expect(state.frosting).toBe(before + 8);
    if (chapter === "cookie-corridor") expect(target.armorShred).toBe(0.35);
    if (chapter === "jam-falls" || chapter === "candy-factory") {
      expect(target.distance).toBeLessThan(distance);
      expect(target.x).toBeCloseTo(pointAtDistance(level.paths[0], target.distance).x);
      expect(target.remaining).toBeCloseTo(level.paths[0].totalLength - target.distance);
    }
    if (chapter === "parlour-hall" || chapter === "candy-cane-pass") expect(target.stunMs).toBeGreaterThan(0);
    if (chapter === "chocolate-fountain") expect(target.dotMs).toBe(4000);
    if (chapter === "honey-swirl") expect(target.slowFactor).toBe(0.75);

    state.spawnQueue = [];
    state.enemies = [];
    stepSimulation(state, level, [], STEP_MS);
    expect(state.phase).toBe("prep");
    expect(state.encounter!.used).toBe(false);
    const saved = snapshotBattle(state, level, ["shiro"]);
    const restored = restoreBattle(parseBattleSnapshot(JSON.parse(JSON.stringify(saved)))!, level);
    expect(restored?.encounter).toEqual(state.encounter);
  });

  function startCast() {
    const state = createBattle(level, 8);
    state.waveIndex = 4;
    stepSimulation(state, level, [{ kind: "startWave" }], STEP_MS);
    const boss = state.enemies.find((e) => getEnemy(e.kind).boss)!;
    boss.distance = 175;
    stepSimulation(state, level, [], STEP_MS);
    expect(state.encounter!.remaining).toBe(WINDUP_MS);
    return { state, boss };
  }

  it("allows interruption during tactical pause, without a second cast", () => {
    const { state } = startCast();
    stepSimulation(state, level, [], 0);
    expect(state.encounter!.remaining).toBe(WINDUP_MS);
    stepSimulation(state, level, [trigger], 0);
    expect(state.encounter).toMatchObject({ used: true, remaining: 0, interrupted: true });
    for (let i = 0; i < 350; i++) stepSimulation(state, level, [], STEP_MS);
    expect(state.encounter).toMatchObject({ remaining: 0, noticeMs: 0, interrupted: true });
  });

  it("cancels a departed caster, including a queued second command", () => {
    const { state } = startCast();
    state.enemies = [];
    stepSimulation(state, level, [trigger], 0);
    expect(state.encounter).toMatchObject({ remaining: 0, resolved: true, used: false });
  });

  it("resolves the chapter skill after its windup", () => {
    const { state, boss } = startCast();
    boss.hp *= 0.5;
    const hp = boss.hp;
    const shield = boss.shieldHp;
    state.spawnQueue = [{ atMs: 0, kind: "gumdrop", pathIndex: 0 }];
    stepSimulation(state, level, [{ kind: "placeTower", slotId: level.slots[0].id, characterId: "shiro" }], 0);
    state.towers[0].cooldownMs = 9000;
    for (let i = 0; i < 41; i++) stepSimulation(state, level, [], 100);
    expect(state.encounter).toMatchObject({ remaining: 0, resolved: true, interrupted: false });
    const minion = state.enemies.find((e) => e.kind === "gumdrop")!;
    const extra = state.enemies.filter((e) => e.noReward).map((e) => e.kind);
    switch (chapter) {
      case "kitchen-cross": expect(extra).toEqual(["gumdrop", "gumdrop"]); break;
      case "cookie-corridor": expect(boss.shieldHp).toBeGreaterThan(shield); break;
      case "parlour-hall": expect(state.towers[0].cooldownMs).toBeGreaterThan(4900); break;
      case "stockroom-loop": expect(extra).toContain("soda"); break;
      case "jam-falls": expect(minion.distance).toBeGreaterThan(300); break;
      case "candy-factory": expect(extra).toContain("lollipop"); break;
      case "chocolate-fountain": expect(boss.hp).toBeGreaterThan(hp); break;
      case "honey-swirl": expect(minion.shieldHp).toBeGreaterThan(0); break;
      case "marshmallow-stairs": expect(extra).toHaveLength(3); break;
      case "candy-cane-pass": expect(boss.distance).toBeGreaterThan(420); break;
      case "cake-hall": expect(extra).toHaveLength(2); expect(boss.shieldHp).toBeGreaterThan(shield); break;
    }
  });
});
