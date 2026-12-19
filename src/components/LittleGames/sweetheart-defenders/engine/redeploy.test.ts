import { describe, expect, it } from "vitest";
import { LEVELS } from "../data/levels";
import { compileLevel, createBattle, getTowerStatsAtSlot, stepSimulation } from "./simulation";
import { getCharacter } from "../data/characters";
import { getSellRefund } from "./economy";
import { parseBattleSnapshot, restoreBattle, snapshotBattle } from "./snapshot";
import type { Command } from "../types";

const level = compileLevel(LEVELS[0]);
const squad = ["shiro", "chococat"];
const [a, b, pool] = level.slots.map(s => s.id);
const move = (from: string, to: string): Command => ({ kind: "redeploy", from, to });

function setup() {
  const state = createBattle(level, 12);
  state.frosting = 1000;
  stepSimulation(state, level, [
    { kind: "placeTower", slotId: a, characterId: squad[0] },
    { kind: "placeTower", slotId: b, characterId: squad[1] },
    { kind: "upgradeTower", slotId: a },
    { kind: "upgradeTower", slotId: a },
    { kind: "upgradeTower", slotId: a, spec: "b" },
    { kind: "setTargeting", slotId: a, mode: "flying" },
  ], 0);
  return state;
}

describe("prep redeployment", () => {
  it("recomputes terrain at the destination and preserves the tower through a checkpoint", () => {
    const state = setup();
    const before = state.frosting;
    const original = { ...state.towers[0] };
    stepSimulation(state, level, [move(a, pool)], 0);
    expect(state.towers[0]).toEqual({ ...original, slotId: pool });
    expect(state.frosting).toBe(before - 15);
    const saved = parseBattleSnapshot(snapshotBattle(state, level, squad))!;
    const restored = restoreBattle(saved, level)!;
    expect(restored.frosting).toBe(before - 15);
    expect(restored.towers[0]).toMatchObject({ slotId: pool, level: 4, spec: "b", targeting: "flying", paid: original.paid });
    const range = (slot: string) => getTowerStatsAtSlot(level, slot, getCharacter("shiro")!, 4, "b").range;
    expect(range(pool)).toBeCloseTo(range(a) * 1.2);
    stepSimulation(restored, level, [{ kind: "sellTower", slotId: pool }], 0);
    expect(restored.frosting).toBe(before - 15 + getSellRefund(original.paid));
  });

  it("swaps atomically even when the map is full and charges only the move fees", () => {
    const state = setup();
    state.frosting = 100000;
    for (const slot of level.slots.slice(2)) {
      stepSimulation(state, level, [{ kind: "placeTower", slotId: slot.id, characterId: "shiro" }], 0);
    }
    state.frosting = 30;
    const towers = state.towers.map(t => ({ ...t }));
    stepSimulation(state, level, [move(a, b)], 0);
    expect(state.frosting).toBe(0);
    expect(state.towers).toEqual([{ ...towers[0], slotId: b }, { ...towers[1], slotId: a }, ...towers.slice(2)]);
  });

  it("rejects stale, unaffordable and combat moves, including a paused wave", () => {
    const state = setup();
    const towers = state.towers.map(t => ({ ...t }));
    state.frosting = 29;
    stepSimulation(state, level, [move(a, b), move(pool, b), move(a, a), move(a, "missing")], 0);
    expect(state.frosting).toBe(29);
    state.frosting = 14;
    stepSimulation(state, level, [move(a, pool)], 0);
    expect(state.frosting).toBe(14);
    stepSimulation(state, level, [{ kind: "startWave" }], 0);
    const money = state.frosting;
    stepSimulation(state, level, [move(a, pool), move(b, a)], 0);
    expect(state.frosting).toBe(money);
    expect(state.towers).toEqual(towers);
  });
});
