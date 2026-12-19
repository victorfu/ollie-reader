// 隊伍擊殺就是當場經驗值。讀檔沿用 kills，不另存可能與它矛盾的等級。
export const CAPTAIN_RANKS = [
  { level: 1, next: 15, damage: 19, interval: 740, capacity: 3 },
  { level: 2, next: 50, damage: 27, interval: 740, capacity: 3 },
  { level: 3, next: 100, damage: 35, interval: 740, capacity: 4 },
  { level: 4, next: null, damage: 46, interval: 600, capacity: 4 },
] as const;

export function captainStats(kills: number) {
  for (const rank of CAPTAIN_RANKS) {
    if (rank.next === null || kills < rank.next) return rank;
  }
  return CAPTAIN_RANKS[0];
}
