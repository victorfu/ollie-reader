import { describe, expect, it } from "vitest";
import {
  getEarlyStartBonus,
  getInvestedCost,
  getPlaceCost,
  getPlacementCost,
  getSellRefund,
  getUpgradeCost,
} from "./economy";
import {
  DUPLICATE_COST_STEP,
  EARLY_START_BONUS_PER_SECOND,
  RARITY_TIERS,
  SELL_REFUND_RATIO,
} from "../constants";
import type { TowerCharacter } from "../types";

function makeCharacter(rarity: TowerCharacter["rarity"]): TowerCharacter {
  return {
    id: "test-character",
    name: "Test Character",
    nameZh: "測試角色",
    elements: ["spark"],
    rarity,
    sprite: "test.png",
  };
}

describe("tower costs", () => {
  it("charges the rarity tier price to place a tower", () => {
    expect(getPlaceCost(makeCharacter("common"))).toBe(RARITY_TIERS.common.cost);
    expect(getPlaceCost(makeCharacter("warden"))).toBe(RARITY_TIERS.warden.cost);
  });

  it("makes each upgrade step cost more than the last", () => {
    const pet = makeCharacter("uncommon");

    expect(getUpgradeCost(pet, 2)).toBeGreaterThan(getUpgradeCost(pet, 1));
  });

  it("sums placement plus every upgrade into the invested cost", () => {
    const pet = makeCharacter("rare");

    expect(getInvestedCost(pet, 1)).toBe(getPlaceCost(pet));
    expect(getInvestedCost(pet, 2)).toBe(
      getPlaceCost(pet) + getUpgradeCost(pet, 1),
    );
    expect(getInvestedCost(pet, 3)).toBe(
      getPlaceCost(pet) + getUpgradeCost(pet, 1) + getUpgradeCost(pet, 2),
    );
  });
});

describe("getPlacementCost", () => {
  const copies = (count: number, characterId = "test-character") =>
    Array.from({ length: count }, () => ({ characterId }));

  it("charges the plain tier price for the first copy of a character", () => {
    const pet = makeCharacter("common");

    expect(getPlacementCost([], pet)).toBe(getPlaceCost(pet));
    // 別的角色放再多座都不影響這一隻的價錢。
    expect(getPlacementCost(copies(6, "someone-else"), pet)).toBe(
      getPlaceCost(pet),
    );
  });

  it("adds a fixed share of the base price for every copy already on the field", () => {
    for (const rarity of ["common", "rare", "mythling"] as const) {
      const pet = makeCharacter(rarity);
      const base = getPlaceCost(pet);

      for (const count of [1, 2, 5, 18]) {
        const expected =
          base + Math.round((base * DUPLICATE_COST_STEP * count) / 5) * 5;
        expect(getPlacementCost(copies(count), pet)).toBe(expected);
      }
    }
  });

  it("keeps rising with every copy and always lands on a multiple of 5", () => {
    const pet = makeCharacter("uncommon");
    let previous = 0;

    for (let count = 0; count < 19; count += 1) {
      const cost = getPlacementCost(copies(count), pet);
      expect(cost).toBeGreaterThan(previous);
      expect(cost % 5).toBe(0);
      previous = cost;
    }
  });
});

describe("getSellRefund", () => {
  it("refunds a fixed share of what was actually paid, never all of it", () => {
    for (const paid of [60, 75, 204, 1234]) {
      const refund = getSellRefund(paid);

      expect(refund).toBe(Math.floor(paid * SELL_REFUND_RATIO));
      expect(refund).toBeLessThan(paid);
      expect(refund).toBeGreaterThan(0);
    }
  });

  it("refunds more for a more upgraded tower", () => {
    const pet = makeCharacter("common");

    expect(getSellRefund(getInvestedCost(pet, 3))).toBeGreaterThan(
      getSellRefund(getInvestedCost(pet, 1)),
    );
  });

  it("returns a whole number of frosting", () => {
    expect(Number.isInteger(getSellRefund(333))).toBe(true);
  });
});

describe("getEarlyStartBonus", () => {
  it("pays out proportionally to the prep time skipped", () => {
    expect(getEarlyStartBonus(10_000)).toBe(10 * EARLY_START_BONUS_PER_SECOND);
    expect(getEarlyStartBonus(20_000)).toBe(
      2 * getEarlyStartBonus(10_000),
    );
  });

  it("pays nothing once prep time has run out", () => {
    expect(getEarlyStartBonus(0)).toBe(0);
    expect(getEarlyStartBonus(-500)).toBe(0);
  });

  it("returns a whole number of frosting", () => {
    expect(Number.isInteger(getEarlyStartBonus(7_777))).toBe(true);
  });
});
