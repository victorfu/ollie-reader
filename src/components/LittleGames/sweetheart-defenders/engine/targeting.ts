import { getEnemy } from "../data/enemies";
import { distanceSquared } from "./path";
import type { LiveEnemy, TowerArchetype, Vec2 } from "../types";

/**
 * 一座塔「先打誰」。
 *
 * - first：最接近櫃檯的那隻（預設，塔防的標準打法）
 * - strongest：剩餘血量 + 護盾最多的
 * - weakest：剩餘血量 + 護盾最少的
 * - flying：先打會飛的；天上沒東西就照 first
 */
export const TARGETING_MODES = [
  "first",
  "strongest",
  "weakest",
  "flying",
] as const;
export type TargetingMode = (typeof TARGETING_MODES)[number];

export const DEFAULT_TARGETING_MODE: TargetingMode = "first";

export function isTargetingMode(value: unknown): value is TargetingMode {
  return TARGETING_MODES.includes(value as TargetingMode);
}

/**
 * 這種打法打不打得到會飛的怪。
 *
 * 重砲是全場單發最痛、又能破甲的塔，代價除了慢，就是砲彈只打得到地面——
 * 天上的糖霜幽靈得靠別的夥伴。沒有這條弱點時，四到八座升滿的重砲自己就能
 * 三星打完壓軸關，其他角色都不必上場。
 */
export function canHitFlying(archetype: TowerArchetype): boolean {
  return archetype !== "cannon";
}

const GROUND_TARGETING_MODES: readonly TargetingMode[] = TARGETING_MODES.filter(
  (mode) => mode !== "flying",
);

/** 這種打法可以選的「先打誰」。打不到飛行怪的塔沒有「先打會飛的」。 */
export function targetingModesFor(
  archetype: TowerArchetype,
): readonly TargetingMode[] {
  return canHitFlying(archetype) ? TARGETING_MODES : GROUND_TARGETING_MODES;
}

/**
 * 面板上那顆鈕按一下換下一個模式，輪完回到第一個。
 * 給了 archetype 就只在那種打法能用的模式裡輪。
 */
export function nextTargetingMode(
  mode: TargetingMode,
  archetype?: TowerArchetype,
): TargetingMode {
  const modes = archetype ? targetingModesFor(archetype) : TARGETING_MODES;
  // indexOf 找不到是 -1，+1 之後剛好回到第一個。
  return modes[(modes.indexOf(mode) + 1) % modes.length];
}

/**
 * 這種打法有沒有「先打誰」可以選。
 *
 * 應援不攻擊；藤蔓打的是腳邊整圈的每一隻，選了也沒有差別。
 */
export function usesTargeting(archetype: TowerArchetype): boolean {
  return archetype !== "cheer" && archetype !== "vine";
}

/**
 * 選一個攻擊目標。
 *
 * 預設是射程內最接近櫃檯的那隻——先打快要偷到蛋糕的怪。其他模式平手時也用
 * 「誰最接近櫃檯」決勝，結果才是確定的。暈眩中的怪照樣算目標（牠還在路上，
 * 只是暫時走不動）。
 *
 * hitsFlying 為 false 時（見 canHitFlying）飛行怪完全不列入考慮。
 */
export function findTarget(
  origin: Vec2,
  range: number,
  enemies: LiveEnemy[],
  mode: TargetingMode = DEFAULT_TARGETING_MODE,
  hitsFlying = true,
): LiveEnemy | null {
  const rangeSquared = range * range;
  let best: LiveEnemy | null = null;

  for (const enemy of enemies) {
    if (distanceSquared(origin, enemy) > rangeSquared) continue;
    if (!hitsFlying && getEnemy(enemy.kind).flying === true) continue;
    if (best === null || isBetterTarget(enemy, best, mode)) {
      best = enemy;
    }
  }

  return best;
}

function isBetterTarget(
  candidate: LiveEnemy,
  best: LiveEnemy,
  mode: TargetingMode,
): boolean {
  let difference = 0;

  if (mode === "strongest" || mode === "weakest") {
    const toughness =
      candidate.hp + candidate.shieldHp - (best.hp + best.shieldHp);
    difference = mode === "strongest" ? toughness : -toughness;
  } else if (mode === "flying") {
    difference =
      Number(getEnemy(candidate.kind).flying === true) -
      Number(getEnemy(best.kind).flying === true);
  }

  if (difference !== 0) return difference > 0;
  return candidate.remaining < best.remaining;
}

/** 濺射與範圍傷害用：找出以 center 為圓心、半徑內的所有敵人。 */
export function findEnemiesInRadius(
  center: Vec2,
  radius: number,
  enemies: LiveEnemy[],
): LiveEnemy[] {
  const radiusSquared = radius * radius;
  return enemies.filter(
    (enemy) => distanceSquared(center, enemy) <= radiusSquared,
  );
}
