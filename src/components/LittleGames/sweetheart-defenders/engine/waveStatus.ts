import { getEnemy } from "../data/enemies";
import type { BattleState, EnemyKind, LiveEnemy } from "../types";

export type Counts = Partial<Record<EnemyKind, number>>;

// 預告用原始波表；開戰後計算場上與待出發的單位，含召喚與分裂。
export function remainingCounts({ enemies, spawnQueue }: Pick<BattleState, "enemies" | "spawnQueue">) {
  const counts: Counts = {};
  for (const { kind } of spawnQueue) counts[kind] = (counts[kind] ?? 0) + 1;
  for (const { kind } of enemies) counts[kind] = (counts[kind] ?? 0) + 1;
  return counts;
}

export function sameCounts(a?: Counts, b?: Counts) {
  if (!a || !b) return a === b;
  for (const key in a) if (a[key as EnemyKind] !== b[key as EnemyKind]) return false;
  for (const key in b) if (!(key in a)) return false;
  return true;
}

// 以正常速度四秒的路程作為警戒線；減速或暈眩不會讓警示反覆閃爍。
export function nearCounter(enemy: Pick<LiveEnemy, "kind" | "remaining">) {
  return enemy.remaining < getEnemy(enemy.kind).speed * 4;
}
