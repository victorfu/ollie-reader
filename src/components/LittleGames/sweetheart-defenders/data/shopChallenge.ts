import { LEVELS } from "./levels";
import type { EnemyKind, LevelSpec, WaveGroup } from "../types";

function group(kind: EnemyKind, count: number, gapMs: number, delayMs = 0): WaveGroup {
  return { kind, count, gapMs, delayMs };
}

// 快攻追上前排、分裂怪卡住守備隊、空襲走捷徑。每波的時間皆從開波起算。
const attacks = [
  [group("gumdrop", 10, 660), group("marshmallow", 5, 380, 4200)],
  [group("chocolate", 2, 3200), group("gumdrop", 10, 480, 1700)],
  [group("soda", 5, 1350), group("marshmallow", 8, 400, 5600)],
  [group("gumdrop", 14, 420), group("frosting-ghost", 4, 1400, 3500)],
  [group("pudding-king", 1, 0), group("chocolate", 3, 2200, 1200)],
  [group("lollipop", 6, 950), group("soda", 6, 760, 2600)],
  [group("chocolate", 5, 1900), group("frosting-ghost", 7, 1100, 2700)],
  [group("soda", 9, 850), group("lollipop", 8, 670, 5800)],
  [group("chocolate", 6, 1400), group("marshmallow", 16, 320, 4500), group("frosting-ghost", 6, 850, 8500)],
  [group("cake-titan", 1, 0), group("soda", 5, 1200, 4300), group("lollipop", 6, 750, 10500)],
];

export const SHOP_CHALLENGE: LevelSpec = {
  ...LEVELS[0],
  elite: true,
  hpScale: 2,
  waves: attacks.map((groups, index) => ({ groups, bonus: 15 + index * 4 })),
};
