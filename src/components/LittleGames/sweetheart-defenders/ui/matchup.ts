import { ARCHETYPE_BY_ELEMENT, getEffectiveness } from "../data/elements";
import { canHitFlying } from "../engine/targeting";
import type { EnemySpec, TowerCharacter } from "../types";

// 攻擊類型和主元素都適合才顯示雙倍傷害，與防衛手冊共用。
export function counters(pet: TowerCharacter, enemy: EnemySpec) {
  const element = pet.elements[0];
  const archetype = ARCHETYPE_BY_ELEMENT[element];
  return (
    archetype !== "cheer" &&
    (!enemy.flying || canHitFlying(archetype)) &&
    getEffectiveness(element, enemy.element) === 2
  );
}
