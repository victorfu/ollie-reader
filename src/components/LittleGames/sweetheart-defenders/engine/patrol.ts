import type { Slam } from "./eliteTactics";
import { getEnemy } from "../data/enemies";
import type { LiveEnemy, Vec2 } from "../types";
import { distance, distanceSquared, type CompiledPath } from "./path";

export const OVEN = { x: 580, y: 227 };
export const OVEN_RADIUS = 178;
export const CAPTAIN = "/sweetheart/captain.webp";

export function inOvenRange(point: Vec2) {
  return distanceSquared(point, OVEN) <= OVEN_RADIUS ** 2;
}

export function createPatrol(rally = 920) {
  return {
    rally,
    position: rally,
    hp: 100,
    respawnMs: 0,
    cooldownMs: 0,
    ovenUsed: false,
    slam: null as Slam | null,
    slamCooldown: 5500,
    response: null as "dodged" | "interrupted" | null,
    responseMs: 0,
  };
}

export type Patrol = ReturnType<typeof createPatrol>;

// 將手指落點投影到最近的道路，回傳沿路里程，避開畫面外的出生點和櫃檯。
export function rallyAt(path: CompiledPath, point: Vec2): number | null {
  let closest = 48;
  let result = null;
  for (let i = 1; i < path.points.length; i++) {
    const a = path.points[i - 1];
    const b = path.points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (length * length)));
    const gap = distance(point, { x: a.x + t * dx, y: a.y + t * dy });
    if (gap < closest) {
      closest = gap;
      result = Math.max(100, Math.min(path.totalLength - 80, path.cumulative[i - 1] + length * t));
    }
  }
  return result;
}

// 隊長與兩名守衛共用耐久，調動時讓出道路。每波休整後回滿，集結點保留。
export function advancePatrol(p: Patrol, enemies: LiveEnemy[], dt: number, capacity = 3) {
  p.responseMs = Math.max(0, p.responseMs - dt);
  if (p.responseMs === 0) p.response = null;
  p.cooldownMs = Math.max(0, p.cooldownMs - dt);
  if (p.respawnMs > 0) {
    p.respawnMs = Math.max(0, p.respawnMs - dt);
    if (p.respawnMs === 0) {
      p.hp = 100;
      p.position = p.rally;
    }
    return [];
  }
  const travel = p.rally - p.position;
  p.position += Math.sign(travel) * Math.min(Math.abs(travel), dt * 0.42);
  if (p.position !== p.rally) return [];

  const blocked = enemies.filter((e) => {
    const spec = getEnemy(e.kind);
    return !spec.boss && !spec.flying && e.distance >= p.position - 64 && e.distance <= p.position;
  }).sort((a, b) => b.distance - a.distance).slice(0, capacity);
  for (const enemy of blocked) {
    if (enemy.stunMs <= 0) p.hp -= dt * (enemy.kind === "chocolate" ? 0.021 : 0.009);
  }
  if (p.hp <= 0) {
    p.hp = 0;
    p.respawnMs = 9000;
    return [];
  }
  return blocked;
}

export function titanPhase(enemy: LiveEnemy) {
  const fraction = enemy.hp / enemy.maxHp;
  return fraction > 0.7 ? 1 : fraction > 0.35 ? 2 : 3;
}
