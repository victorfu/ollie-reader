import { getCharacter } from "../data/characters";
import { getEnemy } from "../data/enemies";
import { getPlacementCost } from "./economy";
import { getTowerStatsAtSlot, type CompiledLevel } from "./simulation";
import { canHitFlying } from "./targeting";
import type { CompiledPath } from "./path";
import type { LiveTower, TowerCharacter, TowerSlot, TowerStats, Vec2, WaveGroup } from "../types";

// Sum the portions of each segment inside the range circle. A winding route
// may enter the same tower's range several times.
export function coveredLength(path: CompiledPath, origin: Vec2, range: number) {
  let total = 0;
  for (let i = 1; i < path.points.length; i++) {
    const a = path.points[i - 1], b = path.points[i];
    const length = path.cumulative[i] - path.cumulative[i - 1];
    if (!length) continue;
    const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
    const x = origin.x - a.x, y = origin.y - a.y;
    const along = x * ux + y * uy;
    const across = x * uy - y * ux;
    const halfSquared = range * range - across * across;
    if (halfSquared <= 0) continue;
    const half = Math.sqrt(halfSquared);
    const start = Math.max(0, (path.startDistance ?? 0) - path.cumulative[i - 1]);
    total += Math.max(0, Math.min(length, along + half) - Math.max(start, along - half));
  }
  return total;
}

type Defender = Pick<LiveTower, "slotId" | "characterId" | "level" | "spec" | "mastery">;

export function scoutGroup(
  level: CompiledLevel, group: WaveGroup, towers: readonly Defender[], squad: TowerCharacter[],
) {
  const enemy = getEnemy(group.kind);
  const paths = enemy.flying ? level.flightPaths : level.paths;
  const path = paths[group.pathIndex ?? 0] ?? paths[0];
  const reach = (slot: TowerSlot, stats: TowerStats) => {
    if (stats.archetype === "cheer" || (enemy.flying && !canHitFlying(stats.archetype))) return 0;
    return coveredLength(path, slot, stats.range);
  };
  const occupied = new Set(towers.map(tower => tower.slotId));
  const defenders = towers.flatMap(tower => {
    const slot = level.slotById.get(tower.slotId);
    const pet = getCharacter(tower.characterId);
    if (!slot || !pet) return [];
    const stats = getTowerStatsAtSlot(level, slot.id, pet, tower.level, tower.spec, tower.mastery);
    return [{ pet, slot, inRange: reach(slot, stats) > 0 }];
  });
  const options = squad.map(pet => {
    let best: (TowerSlot & { range: number }) | undefined;
    let longest = 0;
    for (const slot of level.slots) {
      if (occupied.has(slot.id)) continue;
      const stats = getTowerStatsAtSlot(level, slot.id, pet, 1);
      const distance = reach(slot, stats);
      if (distance > longest) {
        best = { ...slot, range: stats.range };
        longest = distance;
      }
    }
    return { pet, slot: best, cost: getPlacementCost(towers, pet), seconds: longest / enemy.speed };
  });
  return { enemy, path, defenders, options };
}
