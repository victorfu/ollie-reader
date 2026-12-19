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
  it("可直線穿過空地，暫停時只更新目的地，超出邊界時保留可見範圍", () => {
    const state = wave();
    expect(rallyAt({ x: NaN, y: 1 })).toBeNull();
    expect(rallyAt({ x: -1, y: 900 })).toEqual({ x: 40, y: 702 });
    const point = { x: 560, y: 490 };
    stepSimulation(state, elite, [{ kind: "rally", point }], 0);
    expect(state.patrol).toMatchObject({ rally: point, position: { x: 860, y: 90 } });
    stepSimulation(state, elite, [], 100);
    expect(state.patrol!.position.x).toBeCloseTo(834.8);
    expect(state.patrol!.position.y).toBeCloseTo(123.6);
    for (let i = 0; i < 12; i++) stepSimulation(state, elite, [], 100);
    expect(state.patrol!.position).toEqual(point);
    const normal = createBattle(story, 17);
    stepSimulation(normal, story, [rally], 0);
    expect(normal.patrol?.position).toEqual(rally.point);
  });

  it("只攔三名地面小怪，陣亡後九秒回到新集結點", () => {
    const patrol = createPatrol();
    const enemy = wave().enemies[0];
    const crowd = Array.from({ length: 4 }, (_, uid) => ({
      ...enemy,
      uid,
      x: 840,
      y: 90,
      remaining: 880 - uid,
    }));
    const targets = advancePatrol(
      patrol,
      [
        { ...enemy, x: 860, y: 90, remaining: 5, kind: "frosting-ghost" },
        { ...enemy, x: 860, y: 90, remaining: 10, kind: "cake-titan" },
        ...crowd,
      ],
      STEP_MS,
    );
    expect(targets.map((target) => target.uid)).toEqual([3, 2, 1]);
    patrol.hp = 0.01;
    expect(advancePatrol(patrol, crowd, STEP_MS)).toEqual([]);
    expect(patrol.respawnMs).toBe(9000);
    patrol.rally = { x: 400, y: 200 };
    advancePatrol(patrol, crowd, 9000);
    expect(patrol).toMatchObject({ hp: 100, position: { x: 400, y: 200 }, respawnMs: 0 });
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
    expect(parseBattleSnapshot({ ...saved, rally: { x: -4, y: 920 } })).toBeNull();
    const legacy = parseBattleSnapshot({ ...saved, version: 3, rally: 620 })!;
    expect(restoreBattle(legacy, elite)?.patrol?.position).toEqual({ x: 560, y: 90 });
    const old = snapshotBattle(createBattle(story, 17), story, ["shiro"])!;
    const oldStory = parseBattleSnapshot({ ...old, version: 1, rally: undefined })!;
    expect(restoreBattle(oldStory, story)?.patrol?.position).toEqual(LEVELS[0].captainStart);
  });

  it("不用指令就會普攻近身小怪，保留盾擊", () => {
    const state = wave();
    const first = state.enemies[0];
    Object.assign(first, { x: 840, y: 90, distance: 900, hp: 200 });
    stepSimulation(state, elite, [], STEP_MS);
    expect(first.hp).toBe(181);
    expect(state.patrol?.bashMs).toBe(0);
    expect(first.distance).toBe(900);
    stepSimulation(state, elite, [], STEP_MS);
    expect(first.hp).toBe(181);
  });

  it("群怪自動盾擊，只傷害範圍內地面怪，暫停與陣亡時不出手", () => {
    const state = wave();
    const first = { ...state.enemies[0], hp: 200, x: 840, y: 90, distance: 900 };
    const second = { ...first, uid: 12, x: 980, distance: 1040 };
    const flying = { ...first, uid: 13, kind: "frosting-ghost" as const };
    const distant = { ...first, uid: 14, x: 500, distance: 560 };
    state.enemies = [first, second, flying, distant];
    stepSimulation(state, elite, [], 0);
    expect(first.hp).toBe(200);
    expect(state.patrol?.bashMs).toBe(0);
    stepSimulation(state, elite, [], STEP_MS);
    expect(state.enemies.map((enemy) => enemy.hp)).toEqual([143, 143, 200, 200]);
    expect(first.stunMs).toBeCloseTo(1500 - STEP_MS);
    expect(state.patrol?.bashMs).toBe(12000);
    stepSimulation(state, elite, [], 0);
    expect(state.patrol?.bashMs).toBe(12000);
    stepSimulation(state, elite, [], 800);
    expect(state.patrol?.bashMs).toBe(11200);
    expect(first.hp).toBe(124);
    Object.assign(state.patrol!, { hp: 0, respawnMs: 9000, bashMs: 0, cooldownMs: 0 });
    stepSimulation(state, elite, [], STEP_MS);
    expect(state.patrol?.bashMs).toBe(0);
    expect(first.hp).toBe(124);
  });

  it("首領不能被攔截，仍然會遭到盾擊與普攻", () => {
    const state = wave(9);
    const boss = state.enemies[0];
    Object.assign(boss, { x: 840, y: 90, distance: 900 });
    stepSimulation(state, elite, [], STEP_MS);
    expect(boss.hp).toBe(boss.maxHp - 57);
    expect(boss.stunMs).toBeGreaterThan(0);
    boss.stunMs = 0;
    stepSimulation(state, elite, [], 750);
    expect(boss.hp).toBe(boss.maxHp - 76);
    expect(boss.distance).toBeGreaterThan(900);
  });

  it("移動中也會自動盾擊，擊殺計入獎勵，新波次保留目的地", () => {
    const state = wave();
    const patrol = state.patrol!;
    const point = { x: 500, y: 280 };
    Object.assign(state.enemies[0], patrol.position, { hp: 1, kind: "chocolate" });
    state.spawnQueue = [];
    const balance = state.frosting;
    stepSimulation(state, elite, [{ kind: "rally", point }], 100);
    expect(state.kills).toBe(1);
    expect(state.frosting).toBeGreaterThan(balance);
    expect(patrol.bashMs).toBe(12000);
    expect(state.phase).toBe("prep");
    expect(state.patrol).toMatchObject({ position: point, rally: point, bashMs: 0 });
  });

  it("沒有適合的目標不空放，落單的小怪快擦身而過時才盾擊", () => {
    const state = wave();
    const first = state.enemies[0];
    Object.assign(first, { x: 745, y: 90, distance: 805, hp: 200, kind: "frosting-ghost" });
    stepSimulation(state, elite, [], 700);
    expect(state.patrol?.bashMs).toBe(0);
    Object.assign(first, { x: 745, y: 90, distance: 805, kind: "gumdrop" });
    stepSimulation(state, elite, [], 400);
    expect(state.patrol?.bashMs).toBe(0);
    Object.assign(first, { x: 990, distance: 1050 });
    stepSimulation(state, elite, [], STEP_MS);
    expect(state.patrol?.bashMs).toBe(12000);
  });

  it("只指定一次站位就會等怪聚攏並擊倒敵人，不必下攻擊指令", () => {
    const state = wave();
    stepSimulation(state, elite, [{ kind: "rally", point: { x: 165, y: 90 } }], STEP_MS);
    for (let i = 0; i < 420; i++) stepSimulation(state, elite, [], STEP_MS);
    expect(state.patrol!.bashMs).toBeGreaterThan(0);
    expect(state.kills).toBeGreaterThan(0);
  });

  it("初始隊伍可以完成全部十波", () => {
    expect(elite.spec.waves).toHaveLength(10);
    const state = playThrough(SHOP_CHALLENGE, everyDefaultSquad()[1], { useUltimates: true });
    expect(state.phase).toBe("cleared");
  });
});

describe("故事關卡的餅乾騎士", () => {
  it.each(LEVELS)("$nameZh 能自由移動、存檔與自動作戰，不需手動攻擊", (spec) => {
    const level = compileLevel(spec);
    const state = createBattle(level, 1);
    expect(state.patrol?.position).toEqual(spec.captainStart);
    expect(state.patrol).toBeDefined();
    const point = { x: 646, y: 358 };
    stepSimulation(state, level, [{ kind: "rally", point }], 0);
    const saved = snapshotBattle(state, level, ["shiro"])!;
    expect(saved.elite).toBeUndefined();
    const resumed = restoreBattle(parseBattleSnapshot(JSON.parse(JSON.stringify(saved)))!, level)!;
    expect(resumed.patrol?.position).toEqual(point);
    expect(resumed.encounter?.chapter).toBe(spec.chapter);
    stepSimulation(resumed, level, [{ kind: "startWave" }], STEP_MS);
    const enemy = resumed.enemies[0];
    Object.assign(enemy, point, { kind: "gumdrop", hp: 200, remaining: 800 });
    resumed.enemies = [enemy];
    stepSimulation(resumed, level, [{ kind: "oven" }], 0);
    expect(resumed.patrol?.ovenUsed).toBe(false);
    stepSimulation(resumed, level, [], STEP_MS);
    expect(enemy.hp).toBe(181);
    Object.assign(enemy, point, { kind: "chocolate" });
    stepSimulation(resumed, level, [], STEP_MS);
    expect(enemy.hp).toBe(124);
    expect(resumed.patrol?.bashMs).toBe(12000);
  });

  it("故事模式的蛋糕巨人不會因騎士出場而獲得精英重擊", () => {
    const level = compileLevel(LEVELS[11]);
    const state = createBattle(level, 1);
    state.waveIndex = 9;
    state.patrol!.slamCooldown = 0;
    stepSimulation(state, level, [{ kind: "startWave" }], STEP_MS);
    expect(state.enemies.some((enemy) => enemy.kind === "cake-titan")).toBe(true);
    expect(state.patrol?.slam).toBeNull();
  });

  it("辨認舊版精英練習與故事存檔，拒絕把其他故事關誤讀為精英", () => {
    const saved = snapshotBattle(createBattle(story, 1), story, ["shiro"])!;
    const v4Elite = parseBattleSnapshot({ ...saved, version: 4 })!;
    expect(v4Elite.elite).toBe(true);
    expect(restoreBattle(v4Elite, elite)?.patrol?.position).toEqual(saved.rally);
    expect(restoreBattle(v4Elite, story)).toBeNull();
    const old = parseBattleSnapshot({ ...saved, version: 4, rally: undefined })!;
    expect(restoreBattle(old, story)?.patrol?.position).toEqual(story.spec.captainStart);
    expect(parseBattleSnapshot({ ...saved, levelId: LEVELS[1].id, elite: true })).toBeNull();
  });
});
