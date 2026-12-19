import { describe, expect, it } from "vitest";
import { STEP_MS } from "../constants";
import { LEVELS } from "../data/levels";
import { SHOP_CHALLENGE } from "../data/shopChallenge";
import { advancePatrol, createPatrol, rallyAt, titanPhase } from "./patrol";
import { compileLevel, createBattle, stepSimulation } from "./simulation";
import { parseBattleSnapshot, restoreBattle, snapshotBattle } from "./snapshot";
import { everyDefaultSquad, playThrough } from "./testBot";

const elite = compileLevel(SHOP_CHALLENGE);
const story = compileLevel(LEVELS[0]);
const rally = { kind: "rally", point: { x: 560, y: 92 } } as const;

function wave(index = 0) {
  const state = createBattle(elite, 17);
  state.waveIndex = index;
  stepSimulation(state, elite, [{ kind: "startWave" }], STEP_MS);
  return state;
}

describe("店門小徑精英挑戰", () => {
  it("移動到道路上的集結點，暫停不移動，離開道路的指令無效", () => {
    const state = wave();
    expect(rallyAt(elite.paths[0], { x: 580, y: 220 })).toBeNull();
    stepSimulation(state, elite, [rally], 0);
    expect(state.patrol).toMatchObject({ rally: 620, position: 920 });
    stepSimulation(state, elite, [], 100);
    expect(state.patrol?.position).toBe(878);
    const normal = createBattle(story, 17);
    stepSimulation(normal, story, [rally], 0);
    expect(normal.patrol).toBeUndefined();
  });

  it("只攔三名地面小怪，陣亡後九秒回到新集結點", () => {
    const patrol = createPatrol();
    const enemy = wave().enemies[0];
    const crowd = Array.from({ length: 4 }, (_, uid) => ({ ...enemy, uid, distance: 880 + uid }));
    const targets = advancePatrol(patrol, [
      { ...enemy, distance: 915, kind: "frosting-ghost" },
      { ...enemy, distance: 910, kind: "cake-titan" },
      ...crowd,
    ], STEP_MS);
    expect(targets.map((target) => target.uid)).toEqual([3, 2, 1]);
    patrol.hp = 0.01;
    expect(advancePatrol(patrol, crowd, STEP_MS)).toEqual([]);
    expect(patrol.respawnMs).toBe(9000);
    patrol.rally = 620;
    advancePatrol(patrol, crowd, 9000);
    expect(patrol).toMatchObject({ hp: 100, position: 620, respawnMs: 0 });
  });

  it("烤箱有目標才消耗，擊殺結算一次，下一波恢復", () => {
    const state = wave();
    const oven = { kind: "oven" } as const;
    stepSimulation(state, elite, [oven], 0);
    expect(state.patrol?.ovenUsed).toBe(false);
    const target = { ...state.enemies[0], x: 580, y: 90 };
    state.enemies = [target];
    stepSimulation(state, elite, [oven], 0);
    expect(state.kills).toBe(1);
    expect(state.patrol?.ovenUsed).toBe(true);
    state.enemies = [{ ...target, hp: target.maxHp }];
    stepSimulation(state, elite, [oven], 0);
    expect(state.kills).toBe(1);
    state.enemies = [];
    state.spawnQueue = [];
    stepSimulation(state, elite, [], STEP_MS);
    expect(state.phase).toBe("prep");
    expect(state.patrol?.ovenUsed).toBe(false);
  });

  it("蛋糕巨人在七成血加快召喚，三成半血衝刺", () => {
    const state = wave(9);
    const titan = state.enemies[0];
    expect(titan.kind).toBe("cake-titan");
    expect(titanPhase(titan)).toBe(1);
    titan.hp = titan.maxHp * 0.7;
    titan.nextSummonMs = state.timeMs;
    const now = state.timeMs;
    stepSimulation(state, elite, [], STEP_MS);
    expect(titan.nextSummonMs - now).toBe(2500);
    expect(state.enemies).toHaveLength(3);
    titan.hp = titan.maxHp * 0.35;
    const before = titan.distance;
    stepSimulation(state, elite, [], 100);
    expect(titan.distance - before).toBeCloseTo(29 * 2.4 * 0.1);
  });

  it("精英集結點可接續，拒絕混用故事模式，舊故事存檔可讀", () => {
    const state = createBattle(elite, 17);
    stepSimulation(state, elite, [rally], 0);
    const saved = snapshotBattle(state, elite, ["shiro"])!;
    const parsed = parseBattleSnapshot(JSON.parse(JSON.stringify(saved)))!;
    expect(restoreBattle(parsed, elite)).toEqual(state);
    expect(restoreBattle(parsed, story)).toBeNull();
    expect(restoreBattle({ ...parsed, rally: 99999 }, elite)).toBeNull();
    expect(parseBattleSnapshot({ ...saved, rally: "oops" })).toBeNull();
    const old = snapshotBattle(createBattle(story, 17), story, ["shiro"])!;
    expect(parseBattleSnapshot({ ...old, version: 1 })).toEqual(old);
  });

  it("初始隊伍可以完成全部十波", () => {
    expect(elite.spec.waves).toHaveLength(10);
    const state = playThrough(SHOP_CHALLENGE, everyDefaultSquad()[1], { useUltimates: true });
    expect(state.phase).toBe("cleared");
  });
});
