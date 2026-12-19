import { describe, expect, it } from "vitest";
import { compileLevel, createBattle, stepSimulation } from "./simulation";
import {
  getPlaceCost,
  getPlacementCost,
  getSellRefund,
  getUpgradeCost,
} from "./economy";
import { getCharacter } from "../data/characters";
import { SELL_REFUND_RATIO } from "../constants";
import type { BattleState, Command, LevelSpec } from "../types";

/**
 * 同一個角色越放越貴。
 *
 * 這一檔鎖的是「實際扣的錢、塔上記的帳、賣掉退的錢」三者一致：畫面顯示的價錢
 * 與模擬扣的價錢來自同一個函式（getPlacementCost），退款則照這座塔真的付過的
 * 金額算，所以賣掉重買永遠是賠錢的。
 */

const CHOCOCAT = getCharacter("chococat")!;
const SHIRO = getCharacter("shiro")!;

function makeLevel(overrides: Partial<LevelSpec> = {}) {
  return compileLevel({
    id: "placement-test",
    nameZh: "放塔測試",
    paths: [
      [
        { x: -60, y: 300 },
        { x: 1240, y: 300 },
      ],
    ],
    slotPlan: { count: 6 },
    waves: [
      {
        groups: [{ kind: "gumdrop", count: 1, gapMs: 0, delayMs: 0 }],
        bonus: 0,
      },
    ],
    startingFrosting: 10_000,
    theme: {
      floor: "#fff",
      floorEdge: "#eee",
      path: "#ddd",
      pathEdge: "#ccc",
      accent: "#f0f",
    },
    coinReward: { clear: 10, threeStars: 5 },
    ...overrides,
  });
}

function send(
  state: BattleState,
  level: ReturnType<typeof makeLevel>,
  ...commands: Command[]
) {
  // dtMs 0：只處理指令，不推進世界。
  stepSimulation(state, level, commands, 0);
}

describe("escalating placement cost", () => {
  it("charges exactly what getPlacementCost quoted, copy after copy", () => {
    const level = makeLevel();
    const state = createBattle(level, 1);

    for (const slot of level.slots) {
      const quoted = getPlacementCost(state.towers, CHOCOCAT);
      const before = state.frosting;

      send(state, level, {
        kind: "placeTower",
        slotId: slot.id,
        characterId: CHOCOCAT.id,
      });

      expect(before - state.frosting).toBe(quoted);
      expect(state.towers.at(-1)?.paid).toBe(quoted);
    }

    const paid = state.towers.map((tower) => tower.paid);
    expect(paid[0]).toBe(getPlaceCost(CHOCOCAT));
    expect([...paid].sort((a, b) => a - b)).toEqual(paid);
    expect(new Set(paid).size).toBe(paid.length);
  });

  it("does not raise the price of a different character", () => {
    const level = makeLevel();
    const state = createBattle(level, 1);

    send(
      state,
      level,
      { kind: "placeTower", slotId: "s1", characterId: CHOCOCAT.id },
      { kind: "placeTower", slotId: "s2", characterId: CHOCOCAT.id },
    );

    expect(getPlacementCost(state.towers, SHIRO)).toBe(getPlaceCost(SHIRO));
  });

  it("refuses the placement when only the base price is affordable", () => {
    const level = makeLevel({ startingFrosting: getPlaceCost(CHOCOCAT) * 2 });
    const state = createBattle(level, 1);

    send(
      state,
      level,
      { kind: "placeTower", slotId: "s1", characterId: CHOCOCAT.id },
      { kind: "placeTower", slotId: "s2", characterId: CHOCOCAT.id },
    );

    // 第二座比底價貴，剩下的錢剛好只夠底價，所以放不下去也不扣錢。
    expect(state.towers).toHaveLength(1);
    expect(state.frosting).toBe(getPlaceCost(CHOCOCAT));
  });

  it("gets cheaper again once a copy is sold", () => {
    const level = makeLevel();
    const state = createBattle(level, 1);

    send(
      state,
      level,
      { kind: "placeTower", slotId: "s1", characterId: CHOCOCAT.id },
      { kind: "placeTower", slotId: "s2", characterId: CHOCOCAT.id },
    );
    const withTwo = getPlacementCost(state.towers, CHOCOCAT);

    send(state, level, { kind: "sellTower", slotId: "s1" });

    expect(getPlacementCost(state.towers, CHOCOCAT)).toBeLessThan(withTwo);
  });
});

describe("refunds follow what was paid", () => {
  it("adds every upgrade to the tower's bill", () => {
    const level = makeLevel();
    const state = createBattle(level, 1);

    send(
      state,
      level,
      { kind: "placeTower", slotId: "s1", characterId: CHOCOCAT.id },
      { kind: "placeTower", slotId: "s2", characterId: CHOCOCAT.id },
      { kind: "upgradeTower", slotId: "s2" },
      { kind: "upgradeTower", slotId: "s2" },
    );

    const second = state.towers[1];
    expect(second.level).toBe(3);
    expect(second.paid).toBe(
      getPlacementCost([state.towers[0]], CHOCOCAT) +
        getUpgradeCost(CHOCOCAT, 1) +
        getUpgradeCost(CHOCOCAT, 2),
    );
  });

  it("refunds the sell ratio of the escalated price, not of the base price", () => {
    const level = makeLevel();
    const state = createBattle(level, 1);

    send(
      state,
      level,
      { kind: "placeTower", slotId: "s1", characterId: CHOCOCAT.id },
      { kind: "placeTower", slotId: "s2", characterId: CHOCOCAT.id },
      { kind: "placeTower", slotId: "s3", characterId: CHOCOCAT.id },
    );
    const third = state.towers[2];
    const before = state.frosting;

    send(state, level, { kind: "sellTower", slotId: "s3" });

    expect(state.frosting - before).toBe(getSellRefund(third.paid));
    expect(state.frosting - before).toBe(
      Math.floor(third.paid * SELL_REFUND_RATIO),
    );
    expect(third.paid).toBeGreaterThan(getPlaceCost(CHOCOCAT));
  });

  it("loses at least 40% on every sell-and-rebuy loop, whichever copy is sold", () => {
    for (const soldSlot of ["s1", "s2", "s3", "s4"]) {
      const level = makeLevel();
      const state = createBattle(level, 1);

      send(
        state,
        level,
        ...["s1", "s2", "s3", "s4"].map(
          (slotId): Command => ({
            kind: "placeTower",
            slotId,
            characterId: CHOCOCAT.id,
          }),
        ),
      );

      const sold = state.towers.find((tower) => tower.slotId === soldSlot)!;
      const start = state.frosting;

      send(
        state,
        level,
        { kind: "sellTower", slotId: soldSlot },
        { kind: "placeTower", slotId: soldSlot, characterId: CHOCOCAT.id },
      );

      const rebought = state.towers.find((tower) => tower.slotId === soldSlot)!;
      // 重買的價錢不會比賣掉的那座便宜，退回來的只有六成。
      expect(rebought.paid).toBeGreaterThanOrEqual(sold.paid);
      expect(start - state.frosting).toBeGreaterThanOrEqual(
        Math.ceil(sold.paid * (1 - SELL_REFUND_RATIO)),
      );
    }
  });
});
