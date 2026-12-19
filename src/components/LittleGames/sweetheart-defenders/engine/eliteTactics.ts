import { getEnemy } from "../data/enemies";
import type { LiveEnemy, Vec2 } from "../types";
import { distanceSquared } from "./path";
import { titanPhase, type Patrol } from "./patrol";

export const SLAM_RADIUS = 130;
export const SLAM_WINDUP_MS = 4000;
export type Slam = { center: Vec2; remaining: number };

// 每位壯漢只能護送一名同伴，同一名小怪也只能領盾一次。
// 以進度最前的為優先，已經走遠的同伴不回頭，故意拉開隊形可拆散護送。
export function escortTarget(guard: LiveEnemy, enemies: LiveEnemy[], startDistance = 0) {
  if (guard.kind !== "chocolate" || guard.escortSpent || guard.stunMs > 0) return;
  let first: LiveEnemy | undefined;
  for (const other of enemies) {
    const spec = getEnemy(other.kind);
    if (other.pathIndex !== guard.pathIndex || spec.flying || spec.boss || other.kind === "chocolate" || other.escortShield) continue;
    if (other.distance < startDistance + 90 || Math.abs(guard.distance - other.distance) > 115) continue;
    if (!first || other.distance > first.distance) first = other;
  }
  return first;
}

// 旋風帶動周圍泡泡沿路加速。多個旋風不能疊加，暈眩可中斷。
export function inSlipstream(enemy: LiveEnemy, enemies: LiveEnemy[]) {
  if (enemy.kind !== "soda" && enemy.kind !== "soda-mini") return false;
  return enemies.some((e) => e.pathIndex === enemy.pathIndex && e.kind === "lollipop" && e.stunMs <= 0 &&
    Math.abs(e.distance - enemy.distance) <= 130);
}

// 鎖定的是出招瞬間的位置。暈眩暫停蓄力，冰糖可直接打斷。
export function advanceSlam(patrol: Patrol, titan: LiveEnemy, dt: number) {
  if (titan.stunMs > 0) return;
  if (!patrol.slam) {
    patrol.slamCooldown = Math.max(0, patrol.slamCooldown - dt);
    if (patrol.slamCooldown === 0 && patrol.hp > 0) {
      patrol.slam = { center: { ...patrol.position }, remaining: SLAM_WINDUP_MS };
    }
    return;
  }
  patrol.slam.remaining -= dt;
  if (patrol.slam.remaining > 0) return;
  const { center } = patrol.slam;
  patrol.slam = null;
  patrol.slamCooldown = titanPhase(titan) === 1 ? 11000 : 7000;
  if (patrol.hp <= 0) return;
  const hit = distanceSquared(patrol.position, center) <= SLAM_RADIUS ** 2;
  if (hit) {
    patrol.hp = 0;
    patrol.respawnMs = 9000;
  }
  return { hit, center };
}
