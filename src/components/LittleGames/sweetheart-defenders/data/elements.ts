import type { AttackStyle, Element, TowerArchetype } from "../types";

// 元素克制環（沿用 Wonder Academy 的設定）：
// spark -> tide -> ember -> leaf -> crystal -> dream -> star -> light -> (spark)
// 每個元素對「下兩個」造成 2 倍傷害，對「前兩個」只有 0.5 倍。
const STRONG_AGAINST: Record<Element, Element[]> = {
  spark: ["tide", "ember"],
  tide: ["ember", "leaf"],
  ember: ["leaf", "crystal"],
  leaf: ["crystal", "dream"],
  crystal: ["dream", "star"],
  dream: ["star", "light"],
  star: ["light", "spark"],
  light: ["spark", "tide"],
};

export function getEffectiveness(
  attacking: Element,
  defending: Element,
): number {
  if (STRONG_AGAINST[attacking].includes(defending)) return 2;
  if (STRONG_AGAINST[defending].includes(attacking)) return 0.5;
  return 1;
}

/** 主元素決定塔的攻擊原型。 */
export const ARCHETYPE_BY_ELEMENT: Record<Element, TowerArchetype> = {
  spark: "rapid",
  tide: "syrup",
  leaf: "vine",
  light: "sniper",
  dream: "lullaby",
  ember: "burst",
  crystal: "cannon",
  star: "cheer",
};

export const ELEMENT_COLOR: Record<Element, string> = {
  spark: "#f7c948",
  tide: "#5bb8e8",
  leaf: "#7ac77a",
  light: "#ffe8a3",
  dream: "#c39cf0",
  ember: "#f58a6b",
  crystal: "#8fd8d2",
  star: "#f79fc4",
};

/** 每種打法的攻擊視覺。讓 8 種塔在畫面上一眼就分得出來。 */
export const ATTACK_STYLE_BY_ARCHETYPE: Record<TowerArchetype, AttackStyle> = {
  rapid: "bolt",
  syrup: "syrupBlob",
  vine: "groundPulse",
  sniper: "beam",
  lullaby: "note",
  burst: "mortar",
  cannon: "shard",
  cheer: "aura",
};

/**
 * 每種原型的基礎數值（1 級、common、無倍率）。平衡時主要調這裡。
 * 射程已跟著 1280×720 的畫布放大過。
 */
export const ARCHETYPE_BASE: Record<
  TowerArchetype,
  {
    range: number;
    damage: number;
    cooldownMs: number;
    splashRadius: number;
    slowFactor: number;
    stunChance: number;
    armorPierce: number;
    cheerBonus: number;
  }
> = {
  rapid: {
    range: 156,
    damage: 8,
    cooldownMs: 320,
    splashRadius: 0,
    slowFactor: 0,
    stunChance: 0,
    armorPierce: 0,
    cheerBonus: 0,
  },
  syrup: {
    range: 146,
    damage: 5,
    cooldownMs: 700,
    splashRadius: 0,
    slowFactor: 0.35,
    stunChance: 0,
    armorPierce: 0,
    cheerBonus: 0,
  },
  vine: {
    range: 125,
    damage: 6,
    cooldownMs: 900,
    splashRadius: 75,
    slowFactor: 0,
    stunChance: 0,
    armorPierce: 0,
    cheerBonus: 0,
  },
  sniper: {
    range: 338,
    damage: 34,
    // 1600 → 2000：「要等很久」得是真的。1600 時六座升滿的狙擊自己就能三星
    // 打完第 10 關，射程蓋住半張圖、秒傷又跟重砲一樣高。
    cooldownMs: 2000,
    splashRadius: 0,
    slowFactor: 0,
    stunChance: 0,
    armorPierce: 0,
    cheerBonus: 0,
  },
  lullaby: {
    range: 169,
    damage: 9,
    cooldownMs: 1100,
    splashRadius: 0,
    slowFactor: 0,
    stunChance: 0.25,
    armorPierce: 0,
    cheerBonus: 0,
  },
  burst: {
    range: 176,
    damage: 16,
    cooldownMs: 1000,
    splashRadius: 81,
    slowFactor: 0,
    stunChance: 0,
    armorPierce: 0,
    cheerBonus: 0,
  },
  cannon: {
    range: 195,
    damage: 40,
    cooldownMs: 1900,
    splashRadius: 0,
    slowFactor: 0,
    stunChance: 0,
    armorPierce: 0.6,
    cheerBonus: 0,
  },
  cheer: {
    range: 140,
    damage: 0,
    cooldownMs: 0,
    splashRadius: 0,
    slowFactor: 0,
    stunChance: 0,
    armorPierce: 0,
    cheerBonus: 0.25,
  },
};

/** 減速與暈眩的持續時間。 */
export const SLOW_DURATION_MS = 1200;
export const STUN_DURATION_MS = 1000;

/**
 * Boss 的抗暈。
 *
 * Boss 身上的暈眩只剩原本的一半時間；醒來之後有一段免疫期，期間任何暈眩都
 * 無效，還在暈的時候也不能再疊、再延長。沒有這條的話，鋪滿催眠塔可以把 Boss
 * 永遠定在原地——馬卡龍女王的護盾補得比催眠塔的輸出快，那一波就永遠打不完。
 *
 * 以「全體睡著」絕招來算：暈 1.25 秒、免疫 4 秒，Boss 最多有 24% 的時間站著。
 */
export const BOSS_STUN_DURATION_RATIO = 0.5;
export const BOSS_STUN_IMMUNITY_MS = 4000;
