import { describe, expect, it } from "vitest";
import { CHARACTERS, getCharacter } from "../data/characters";
import { ARCHETYPE_BY_ELEMENT } from "../data/elements";
import { LEVELS } from "../data/levels";
import { SHOP_CHALLENGE } from "../data/shopChallenge";
import type { Command } from "../types";
import { captainStats } from "./captain";
import { getTowerStats } from "./combat";
import { getSellRefund } from "./economy";
import { compileLevel, createBattle, getTowerStatsAtSlot, stepSimulation } from "./simulation";
import { parseBattleSnapshot, restoreBattle, snapshotBattle } from "./snapshot";

const level = compileLevel(LEVELS[0]);
const slotId = [...level.rangeBonusBySlot.keys()][0];
const special = { kind: "learn", slotId, track: "special" } as const;
const reach = { kind: "learn", slotId, track: "reach" } as const;
const upgrade = { kind: "upgradeTower", slotId, spec: "a" } as const;

function build() {
  const state = createBattle(level, 1);
  state.frosting = 2000;
  const issue = (...commands: Command[]) => stepSimulation(state, level, commands, 0);
  issue({ kind: "placeTower", slotId, characterId: "shiro" });
  return { state, issue, tower: state.towers[0] };
}

describe("專精技能", () => {
  it("專精前、糖霜不足或已滿級均不能購買，兩項投資均計入退款", () => {
    const { state, issue, tower } = build();
    issue(upgrade, upgrade, special);
    expect(tower.mastery).toBeUndefined();
    issue(upgrade);
    const paid = tower.paid;
    state.frosting = 79;
    issue(reach);
    expect(state.frosting).toBe(79);
    state.frosting = 800;
    issue(reach, special, special, special, reach, reach);
    expect(tower.mastery).toEqual({ special: 2, reach: 2 });
    expect(state.frosting).toBe(390);
    expect(tower.paid).toBe(paid + 410);
    issue({ kind: "sellTower", slotId });
    expect(state.frosting).toBe(390 + getSellRefund(paid + 410));
  });

  it("對應兩條專精、應援塔與糖霜池的實際效果", () => {
    const shiro = getCharacter("shiro")!;
    const ranks = { reach: 2, special: 1 };
    const a = getTowerStatsAtSlot(level, slotId, shiro, 4, "a", ranks);
    const base = getTowerStats(shiro, 4, "a");
    expect(a.range).toBeCloseTo(base.range * 1.16 * 1.2);
    expect(a.damage).toBeCloseTo(base.damage * 1.16);
    const b = getTowerStats(shiro, 4, "b", ranks);
    expect(b.cooldownMs).toBeCloseTo(getTowerStats(shiro, 4, "b").cooldownMs / 1.16);
    const cheer = CHARACTERS.find((pet) => ARCHETYPE_BY_ELEMENT[pet.elements[0]] === "cheer")!;
    expect(getTowerStats(cheer, 4, "a", ranks).cheerBonus)
      .toBeCloseTo(getTowerStats(cheer, 4, "a").cheerBonus + 0.08);
  });

  it("存檔獨立保留購買當時的等級，拒絕越級或版本不符的技能", () => {
    const { state, issue } = build();
    issue(upgrade, upgrade, upgrade, reach);
    const saved = snapshotBattle(state, level, ["shiro"])!;
    issue(special);
    const parsed = parseBattleSnapshot(JSON.parse(JSON.stringify(saved)))!;
    expect(restoreBattle(parsed, level)?.towers[0].mastery).toEqual({ special: 0, reach: 1 });
    expect(parseBattleSnapshot({ ...saved, version: 2 })).toBeNull();
    for (const rank of [3, -1, 1.5, "1"]) {
      const bad = { ...saved.towers[0], mastery: { special: 0, reach: rank } };
      expect(parseBattleSnapshot({ ...saved, towers: [bad] })).toBeNull();
    }
  });
});

describe("餅乾騎士", () => {
  it("沿用擊殺數升級，舊版精英存檔可接回，重玩回到一級", () => {
    const elite = compileLevel(SHOP_CHALLENGE);
    const state = createBattle(elite, 9);
    state.kills = 50;
    const saved = snapshotBattle(state, elite, ["shiro"])!;
    const restored = restoreBattle(parseBattleSnapshot({ ...saved, version: 2, rally: 920 })!, elite)!;
    expect(captainStats(restored.kills)).toMatchObject({ level: 3, capacity: 4 });
    expect(captainStats(createBattle(elite, 9).kills).level).toBe(1);
    expect([14, 15, 49, 50, 99, 100, 500].map((kills) => captainStats(kills).level))
      .toEqual([1, 2, 2, 3, 3, 4, 4]);
  });
});
