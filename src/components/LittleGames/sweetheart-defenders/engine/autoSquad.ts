import { MAX_SQUAD_SIZE } from "../constants";
import { DEFAULT_ROSTER_IDS } from "../data/characters";
import { getEnemy } from "../data/enemies";
import type { EnemyKind, LevelSpec, TowerCharacter } from "../types";
import { computeDamage, getTowerStats } from "./combat";
import { getPlaceCost } from "./economy";
import { canHitFlying } from "./targeting";
import { getEnemyHp } from "./waves";
import { playThrough } from "./squadTrial";

// 先用整關的敵軍血量、速度及偷走的蛋糕數估算威脅，再用實際路線試打。
// 分裂的小泡泡也計入。首領召喚和地形效果交由模擬引擎處理。
function threats(level: LevelSpec) {
  const weights = new Map<EnemyKind, number>();
  for (const [index, wave] of level.waves.entries()) {
    function add(kind: EnemyKind, count: number) {
      const enemy = getEnemy(kind);
      const hp = getEnemyHp(kind, index, level.hpScale);
      const risk = count * hp * enemy.speed * enemy.cakeSteal;
      weights.set(kind, (weights.get(kind) ?? 0) + risk);
      if (enemy.splitInto) add(enemy.splitInto.kind, count * enemy.splitInto.count);
    }
    for (const group of wave.groups) add(group.kind, group.count);
  }
  return [...weights].map(([kind, weight]) => ({ enemy: getEnemy(kind), weight }));
}

export function candidateSquads(level: LevelSpec, available: readonly TowerCharacter[]) {
  const roster = [...new Map(available.map((pet) => [pet.id, pet])).values()];
  const risks = threats(level);
  const pool = roster.map((pet) => {
    const stats = getTowerStats(pet, 1);
    const cost = getPlaceCost(pet);
    const damage = risks.map(({ enemy }) => {
      if (!stats.damage || (enemy.flying && !canHitFlying(stats.archetype))) return 0;
      const hit = computeDamage({
        stats,
        secondaryElements: pet.elements.slice(1),
        enemyElement: enemy.element,
        enemyArmor: enemy.armor,
        enemyFlying: enemy.flying,
      });
      // 飛行怪不繞路，多入口也較需要長射程支援。
      const reach = stats.range ** (enemy.flying || level.paths.length > 1 ? 0.8 : 0.5);
      return (hit * reach) / stats.cooldownMs;
    });
    return { id: pet.id, cost, stats, damage };
  });
  if (!pool.some((p) => p.stats.damage > 0 && p.cost <= level.startingFrosting)) return [];

  const byId = new Map(pool.map((p) => [p.id, p]));
  const results: string[][] = [];
  const add = (ids: string[]) => {
    const first = byId.get(ids[0]);
    if (!first || !first.stats.damage || first.cost > level.startingFrosting) return;
    if (!results.some((other) => other.join() === ids.join())) results.push(ids);
  };
  // 比較不同的造價取捨，已經有高輸出的目標降低權重，鼓勵互補。
  for (const economy of [0.8, 0.45, 1.2]) {
    const picked: typeof pool = [];
    const covered = risks.map(() => 0);
    while (picked.length < Math.min(MAX_SQUAD_SIZE, pool.length)) {
      let best;
      let high = -1;
      for (const p of pool) {
        if (picked.includes(p)) continue;
        if (!picked.length && (!p.stats.damage || p.cost > level.startingFrosting)) continue;
        const { archetype } = p.stats;
        const distinct = !picked.some((other) => other.stats.archetype === archetype);
        let score = 0;
        for (const [i, { enemy, weight }] of risks.entries()) {
          const support = p.stats.cheerBonus * covered[i];
          const splash = p.stats.splashRadius && !enemy.boss ? 2 : 1;
          const control = enemy.slowImmune ? 0 : p.stats.slowFactor;
          score += (weight * (p.damage[i] * splash + support + control * covered[i])) / (0.15 + covered[i]);
        }
        score *= (distinct ? 1.6 : 1) / p.cost ** economy;
        if (score > high) {
          best = p;
          high = score;
        }
      }
      if (!best) break;
      picked.push(best);
      best.damage.forEach((value, i) => {
        covered[i] += value;
      });
    }
    const ids = picked.map((p) => p.id);
    add(ids);
    if (level.elite) add([...ids].reverse());
    add([...ids].sort((a, b) => byId.get(a)!.cost - byId.get(b)!.cost));
  }

  // 固定班底的六種組合是保底，避免高造價角色拖垮開局。
  const starters = DEFAULT_ROSTER_IDS.filter((id) => pool.some((p) => p.id === id));
  if (starters.length > MAX_SQUAD_SIZE) {
    for (const id of starters) {
      const ids = starters.filter((other) => other !== id);
      add(ids);
      if (level.elite) add([...ids.slice(2), ...ids.slice(0, 2)]);
    }
  }
  return results;
}

export type TrialResult = { ids: string[]; cakes: number; unaided: number; cleared: boolean };

export function chooseSquad(
  level: LevelSpec,
  candidates: string[][],
  progress?: (done: number, best: TrialResult) => void,
): TrialResult | undefined {
  let best: TrialResult | undefined;
  let bestScore = -1;
  for (const [index, ids] of candidates.entries()) {
    if (!ids.length) continue;
    const active = playThrough(level, ids, { useUltimates: true }, 1);
    const passive = playThrough(level, ids, { useUltimates: false }, 1);
    const cleared = active.phase === "cleared";
    const unaided = passive.phase === "cleared" ? passive.cakes : 0;
    // 先求能過，再看不按技能時的容錯與保住的蛋糕。平手優先採用前面的配隊。
    const score =
      (cleared ? 100 : active.waveIndex) + (unaided ? 50 : 0) + (cleared ? active.cakes * 2 : 0) + unaided;
    if (score > bestScore) {
      bestScore = score;
      best = { ids, cakes: active.cakes, unaided, cleared };
    }
    if (best) progress?.(index + 1, best);
    if (active.cakes === active.maxCakes && unaided === active.maxCakes && cleared) break;
  }
  return best;
}
