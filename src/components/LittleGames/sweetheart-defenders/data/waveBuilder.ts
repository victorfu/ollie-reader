import type { EnemyKind, WaveGroup, WaveSpec } from "../types";

// 編隊表參數依序為數量、間隔、首隻出發時間（毫秒）、入口（與情報頁一致，從 1 起算）。
function group(kind: EnemyKind) {
  return (count: number, gapMs: number, delayMs = 0, entrance = 1): WaveGroup =>
    ({ kind, count, gapMs, delayMs, pathIndex: entrance - 1 });
}

export const gum = group("gumdrop");
export const thief = group("marshmallow");
export const brute = group("chocolate");
export const soda = group("soda");
export const ghost = group("frosting-ghost");
export const spin = group("lollipop");
export const king = group("pudding-king");
export const queen = group("macaron-queen");
export const titan = group("cake-titan");

export type Formations = Record<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10, WaveGroup[]>;

// Show the cue on the leader's actual lane, including waves in which a
// separate group of the same kind attacks alone through another entrance.
export function tacticFor(group: WaveGroup, groups: WaveGroup[]) {
  const partner = (kind: EnemyKind) =>
    groups.some(other => other.pathIndex === group.pathIndex && other.kind === kind);
  if (group.kind === "chocolate" &&
      (partner("gumdrop") || partner("marshmallow") || partner("soda") || partner("lollipop"))) return "escort";
  if (group.kind === "lollipop" && partner("soda")) return "slipstream";
}

export function buildWaves(formations: Formations, teamwork: boolean): WaveSpec[] {
  return Object.values(formations).map((groups, index) => {
    const tactics = teamwork ? groups.map(group => tacticFor(group, groups)) : [];
    return {
      groups,
      bonus: 15 + index * 4,
      escort: tactics.includes("escort"),
      slipstream: tactics.includes("slipstream"),
    };
  });
}
