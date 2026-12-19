import type { Mastery, TowerStats } from "../types";
import type { SpecPath } from "./specialisations";

export const TRACKS = ["special", "reach"] as const;
export const MASTERY_COST = [80, 125] as const;
export const MAX_RANK = MASTERY_COST.length;

export function perk(archetype: TowerStats["archetype"], spec: SpecPath) {
  if (archetype === "cheer") return "inspire";
  return spec === "a" ? "power" : "tempo";
}

export function applyMastery(stats: TowerStats, spec: SpecPath, mastery: Mastery) {
  const ability = perk(stats.archetype, spec);
  const rank = mastery.special;
  return {
    ...stats,
    range: stats.range * (1 + 0.08 * mastery.reach),
    damage: ability === "power" ? stats.damage * (1 + 0.16 * rank) : stats.damage,
    cooldownMs: ability === "tempo" ? stats.cooldownMs / (1 + 0.16 * rank) : stats.cooldownMs,
    cheerBonus: ability === "inspire" ? stats.cheerBonus + 0.08 * rank : stats.cheerBonus,
  };
}
