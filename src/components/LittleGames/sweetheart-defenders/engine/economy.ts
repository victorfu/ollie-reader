import {
  DUPLICATE_COST_STEP,
  EARLY_START_BONUS_PER_SECOND,
  RARITY_TIERS,
  SELL_REFUND_RATIO,
  UPGRADE_COST_MULTIPLIER,
} from "../constants";
import type { TowerCharacter, TowerLevel } from "../types";

/** 準備期每移動一座收費一次，交換兩座各收一次，費用不併入售塔退款。 */
export function redeployCost(swap: boolean) {
  return swap ? 30 : 15;
}

/** 一隻角色的底價：場上還沒有同一隻時，放第一座的費用。 */
export function getPlaceCost(pet: TowerCharacter): number {
  return RARITY_TIERS[pet.rarity].cost;
}

/**
 * **現在**把這隻角色放上塔位要多少糖霜。
 *
 * 同一個角色場上每多一座，下一座就多收底價的 DUPLICATE_COST_STEP（四捨五入到
 * 5）。模擬層扣款與畫面顯示價錢都只走這一個函式，兩邊才不會對不起來。
 */
export function getPlacementCost(
  towers: readonly { characterId: string }[],
  pet: TowerCharacter,
): number {
  const base = getPlaceCost(pet);
  const copies = towers.filter((tower) => tower.characterId === pet.id).length;
  return base + Math.round((base * DUPLICATE_COST_STEP * copies) / 5) * 5;
}

/** 從 currentLevel 升到下一級的費用。 */
export function getUpgradeCost(
  pet: TowerCharacter,
  currentLevel: 1 | 2 | 3,
): number {
  return Math.round(
    RARITY_TIERS[pet.rarity].cost * UPGRADE_COST_MULTIPLIER[currentLevel],
  );
}

/** 以底價放下、一路升到 level 總共要多少糖霜（不含同角色的加價）。 */
export function getInvestedCost(pet: TowerCharacter, level: TowerLevel): number {
  let total = getPlaceCost(pet);
  for (let current = 1; current < level; current += 1) {
    total += getUpgradeCost(pet, current as 1 | 2 | 3);
  }
  return total;
}

/**
 * 賣掉一座塔退回多少糖霜。
 *
 * paid 是這座塔**實際付過**的總額（LiveTower.paid：放下去的價錢 + 每次升級），
 * 不是照底價重算——同角色的加價也照比例退，但永遠只退六成。
 */
export function getSellRefund(paid: number): number {
  return Math.floor(paid * SELL_REFUND_RATIO);
}

/**
 * 提早出發的獎勵。準備時間剩越多給越多，鼓勵玩家佈好塔就趕快開打，
 * 而不是每一波都乾等倒數。
 */
export function getEarlyStartBonus(prepRemainingMs: number): number {
  if (prepRemainingMs <= 0) return 0;
  return Math.floor((prepRemainingMs / 1000) * EARLY_START_BONUS_PER_SECOND);
}
