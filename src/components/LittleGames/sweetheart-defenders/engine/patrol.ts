import { nearCounter } from "./waveStatus";
import type { Slam } from "./eliteTactics";
import { getEnemy } from "../data/enemies";
import type { LiveEnemy, Vec2 } from "../types";
import { distance, distanceSquared } from "./path";
import { HEIGHT, WIDTH } from "../constants";

export const OVEN = { x: 580, y: 227 };
export const OVEN_RADIUS = 178;
export const CAPTAIN = "/sweetheart/captain.webp";

export function inOvenRange(point: Vec2) {
  return distanceSquared(point, OVEN) <= OVEN_RADIUS ** 2;
}

export const BLOCK_RADIUS = 64;
export const BASH_RADIUS = 150;
export const BASH_COOLDOWN_MS = 12_000;
export const BASH_STUN_MS = 1500;
export const BASH_MULTIPLIER = 3;

export function createPatrol(rally: Vec2 = { x: 860, y: 90 }) {
  return {
    rally: { ...rally },
    position: { ...rally },
    bashMs: 0,
    watched: null as { uid: number; distance: number } | null,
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

// 保留畫面邊緣的操作空間，騎士、守衛和血條不會跑出畫布。
export function rallyAt(point: Vec2): Vec2 | null {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  return {
    x: Math.max(40, Math.min(WIDTH - 40, point.x)),
    y: Math.max(66, Math.min(HEIGHT - 18, point.y)),
  };
}

// 攔截與攻擊分開：移動時和面對首領時都能出手，但不會把首領卡在原地。
export function choosePatrolAttack(p: Patrol, enemies: LiveEnemy[]) {
  if (p.hp <= 0 || p.respawnMs > 0) return;
  const targets = enemies.filter(
    (enemy) => !getEnemy(enemy.kind).flying && distanceSquared(p.position, enemy) <= BASH_RADIUS ** 2,
  );
  const melee = targets
    .filter((enemy) => distanceSquared(p.position, enemy) <= BLOCK_RADIUS ** 2)
    .sort((a, b) => a.hp + a.shieldHp - (b.hp + b.shieldHp) || a.remaining - b.remaining)[0];

  // 落單的小怪靠近時先等同伴進圈。若牠會擦身而過，在開始遠離時補盾擊。
  const previous = p.watched;
  p.watched = null;
  if (!p.bashMs && targets.length) {
    const first = targets[0];
    const spec = getEnemy(first.kind);
    const gap = distanceSquared(p.position, first);
    const passing = !melee && previous?.uid === first.uid && gap > previous.distance;
    if (
      targets.length >= 2 ||
      spec.boss ||
      spec.armor > 0 ||
      first.shieldHp > 0 ||
      nearCounter(first) ||
      passing
    ) {
      return { kind: "bash" as const, targets };
    }
    p.watched = { uid: first.uid, distance: gap };
  }
  if (melee && p.cooldownMs === 0) return { kind: "strike" as const, target: melee };
}

export function isMoving(p: Patrol) {
  return p.position.x !== p.rally.x || p.position.y !== p.rally.y;
}

// 隊長與兩名守衛共用耐久，調動時讓出道路。每波休整後回滿，集結點保留。
export function advancePatrol(p: Patrol, enemies: LiveEnemy[], dt: number, capacity = 3) {
  p.responseMs = Math.max(0, p.responseMs - dt);
  if (p.responseMs === 0) p.response = null;
  p.bashMs = Math.max(0, p.bashMs - dt);
  p.cooldownMs = Math.max(0, p.cooldownMs - dt);
  if (p.respawnMs > 0) {
    p.respawnMs = Math.max(0, p.respawnMs - dt);
    if (p.respawnMs === 0) {
      p.hp = 100;
      p.position = { ...p.rally };
    }
    return [];
  }
  if (isMoving(p)) {
    const remaining = distance(p.position, p.rally);
    const step = dt * 0.42;
    if (step < remaining) {
      p.position.x += ((p.rally.x - p.position.x) * step) / remaining;
      p.position.y += ((p.rally.y - p.position.y) * step) / remaining;
      return [];
    }
    p.position = { ...p.rally };
  }

  const blocked = enemies
    .filter((e) => {
      const spec = getEnemy(e.kind);
      return !spec.boss && !spec.flying && distanceSquared(p.position, e) <= BLOCK_RADIUS ** 2;
    })
    .sort((a, b) => a.remaining - b.remaining)
    .slice(0, capacity);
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
