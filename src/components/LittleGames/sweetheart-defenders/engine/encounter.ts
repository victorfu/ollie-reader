import { CHAPTERS, type Chapter } from "../data/chapters";
import { getEnemy } from "../data/enemies";
import type { BattleState, LiveEnemy, Vec2 } from "../types";
import { distanceSquared, pointAtDistance, type CompiledPath } from "./path";

export const WINDUP_MS = 4000;

export type Encounter = {
  chapter: Chapter;
  centers: Vec2[];
  used: boolean;
  caster?: number;
  remaining: number;
  resolved: boolean;
  noticeMs: number;
  interrupted: boolean;
};

export function createEncounter(chapter: Chapter, paths: CompiledPath[]): Encounter {
  const plan = CHAPTERS[chapter];
  const centers: Vec2[] = [];
  for (const path of paths) {
    const point = pointAtDistance(path, plan.at * path.totalLength);
    if (!centers.some((c) => distanceSquared(point, c) < 1)) centers.push(point);
  }
  return { chapter, centers, used: false, remaining: 0, resolved: false, noticeMs: 0, interrupted: false };
}

export function inDevice(encounter: Encounter, enemy: LiveEnemy) {
  if (encounter.chapter === "marshmallow-stairs" && getEnemy(enemy.kind).flying) return true;
  const r = CHAPTERS[encounter.chapter].radius;
  return encounter.centers.some((c) => distanceSquared(enemy, c) <= r * r);
}

// 每波只有一次聯合施法，由第一位存活的首領發動。死亡、離場均取消。
export function checkCaster(state: BattleState) {
  const event = state.encounter;
  if (!event?.remaining || state.enemies.some((e) => e.uid === event.caster)) return;
  event.remaining = 0;
  event.resolved = true;
}

export function advanceEncounter(state: BattleState, dt: number) {
  const event = state.encounter;
  if (!event) return;
  event.noticeMs = Math.max(0, event.noticeMs - dt);
  if (event.resolved) return;
  const boss = state.enemies.find((enemy) => getEnemy(enemy.kind).boss);
  if (!boss) return;
  if (event.caster === undefined) {
    if (boss.distance < 160) return;
    event.caster = boss.uid;
    event.remaining = WINDUP_MS;
    return;
  }
  const caster = state.enemies.find((e) => e.uid === event.caster);
  if (!caster || caster.stunMs > 0) return;
  event.remaining = Math.max(0, event.remaining - dt);
  if (event.remaining > 0) return;
  event.resolved = true;
  event.noticeMs = 2400;
  return caster;
}

export function activateDevice(state: BattleState) {
  const event = state.encounter;
  if (!event || event.used || state.phase !== "wave") return;
  checkCaster(state);
  const targets = state.enemies.filter((e) => inDevice(event, e));
  if (!targets.length && !event.remaining) return;
  event.used = true;
  if (event.remaining) {
    event.remaining = 0;
    event.resolved = true;
    event.interrupted = true;
    event.noticeMs = 2000;
  }
  return targets;
}
