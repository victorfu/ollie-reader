import { describe, expect, it } from "vitest";
import { SHOP_CHALLENGE } from "../data/shopChallenge";
import { STEP_MS } from "../constants";
import { compileLevel, createBattle, stepSimulation } from "./simulation";
import { SLAM_WINDUP_MS } from "./eliteTactics";
import { shieldRatio } from "../render/enemyArt";
import { getEnemy } from "../data/enemies";
import type { EnemyKind } from "../types";

const level = compileLevel(SHOP_CHALLENGE);

function encounter(...kinds: EnemyKind[]) {
  const state = createBattle(level, 17);
  state.phase = "wave";
  state.spawnQueue = kinds.map((kind) => ({ kind, atMs: 0, pathIndex: 0 }));
  stepSimulation(state, level, [], STEP_MS);
  for (const enemy of state.enemies) enemy.distance = 240;
  return state;
}

function telegraph() {
  const state = encounter("cake-titan");
  state.patrol!.slamCooldown = 0;
  stepSimulation(state, level, [], STEP_MS);
  expect(state.patrol!.slam?.remaining).toBe(SLAM_WINDUP_MS);
  return state;
}

describe("精英協同與重擊", () => {
  it("壯漢只護送一次，忽略飛行怪與 Boss，破盾後不會重複套盾", () => {
    const state = encounter("chocolate", "gumdrop", "frosting-ghost", "pudding-king", "marshmallow");
    const [guard, gum, ghost, king, thief] = state.enemies;
    thief.distance += 20;
    stepSimulation(state, level, [], STEP_MS);
    expect(guard.escortSpent).toBe(true);
    expect([gum.shieldHp, ghost.shieldHp, king.shieldHp]).toEqual([0, 0, 0]);
    expect(thief.shieldHp).toBe(Math.ceil(thief.maxHp * 0.4));
    thief.shieldHp /= 2;
    expect(shieldRatio(thief, getEnemy(thief.kind))).toBe(0.5);
    thief.shieldHp = 0;
    stepSimulation(state, level, [], STEP_MS);
    expect(thief.shieldHp).toBe(0);
    expect(gum.shieldHp).toBe(0);
  });

  it("多個旋風加速不疊加，超出距離或暈眩會失效", () => {
    const state = encounter("lollipop", "soda", "lollipop");
    const [a, soda, b] = state.enemies;
    stepSimulation(state, level, [], 100);
    expect(soda.distance - 240).toBeCloseTo(6.6 * 1.28);
    a.stunMs = 500;
    b.distance += 200;
    const before = soda.distance;
    stepSimulation(state, level, [], 100);
    expect(soda.distance - before).toBeCloseTo(6.6);
  });

  it("重擊鎖定原座標，暫停和暈眩不扣倒數，移出紅圈後反擊", () => {
    const state = telegraph();
    const titan = state.enemies[0];
    stepSimulation(state, level, [{ kind: "rally", point: { x: 540, y: 90 } }], 0);
    titan.stunMs = 500;
    stepSimulation(state, level, [], 100);
    expect(state.patrol!.slam).toEqual({ center: { x: 860, y: 90 }, remaining: SLAM_WINDUP_MS });
    titan.stunMs = 0;
    for (let i = 0; i < 40; i++) stepSimulation(state, level, [], 100);
    expect(state.patrol!.slam).toBeNull();
    expect(state.patrol!.hp).toBe(100);
    expect(titan.hp).toBeCloseTo(titan.maxHp * 0.97);
    expect(state.patrol!.response).toBe("dodged");
    stepSimulation(state, level, [], 2000);
    expect(state.patrol!.response).toBeNull();
  });

  it("留在圈內會倒下，糖漿則可中斷一次", () => {
    const hit = telegraph();
    stepSimulation(hit, level, [], SLAM_WINDUP_MS);
    expect(hit.patrol!.respawnMs).toBe(9000);
    const interrupted = telegraph();
    stepSimulation(interrupted, level, [{ kind: "syrup" }], 0);
    expect(interrupted.patrol!.slam).toBeNull();
    expect(interrupted.syrupUsed).toBe(true);
    expect(interrupted.patrol!.response).toBe("interrupted");
    stepSimulation(interrupted, level, [], SLAM_WINDUP_MS);
    expect(interrupted.patrol!.hp).toBe(100);
  });

  it("巨人被烤箱擊殺時立即解除預警，即使戰術暫停", () => {
    const state = telegraph();
    Object.assign(state.enemies[0], { hp: 1, x: 580, y: 90 });
    stepSimulation(state, level, [{ kind: "oven" }], 0);
    expect(state.enemies).toHaveLength(0);
    expect(state.patrol!.slam).toBeNull();
  });
});
