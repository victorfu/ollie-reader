import { describe, expect, it } from "vitest";
import {
  cakesKept,
  everyDefaultSquad,
  isThreeStars,
  playThrough,
} from "./testBot";
import { LEVELS } from "../data/levels";
import type { BattleState, LevelSpec } from "../types";

/**
 * 絕招照常按（一亮就按——真人只會比機器人慢）時的平衡護欄。
 *
 * 每一關跑六支預設隊伍（六隻班底挑五隻），預設隊伍不擲骰子，結果是確定的。
 * 完整的量測是每關 6 支隊伍 × 5 種擺放順序；測試只跑每支隊伍的第一種順序，
 * 門檻照那 6 場訂。
 *
 * 目標與現況：
 * - 每支隊伍每一關都過得了。（達成）
 * - 前三關很寬鬆：中位數守住全部 12 塊。（達成）
 * - 第 9–12 關不保證滿蛋糕。只達成一半：24 場裡 14 場滿蛋糕（30 場的量測是
 *   每關 19–25 場），沒有壓到一半以下。把關卡血量調到 2.2 倍、把絕招威力
 *   砍半、把蛋糕巨人的血加五成都試過：滿蛋糕的場數幾乎不動，先出現的是
 *   「按了絕招還輸」。這幾關的結果是由隊伍組成決定的（帶齊狙擊、爆裂、重砲
 *   就滴水不漏），不是數值鬆緊。
 */

const SQUADS = everyDefaultSquad();

const cache = new Map<string, BattleState[]>();
function runs(level: LevelSpec): BattleState[] {
  let found = cache.get(level.id);
  if (!found) {
    found = SQUADS.map((squad) =>
      playThrough(level, squad, { useUltimates: true }),
    );
    cache.set(level.id, found);
  }
  return found;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 === 1
    ? sorted[Math.floor(middle)]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

describe("with ultimates pressed as soon as they are ready", () => {
  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s can be cleared whichever five default pets are picked",
    { timeout: 60_000 },
    (_name, level) => {
      runs(level).forEach((state, index) => {
        expect(state.phase, `隊伍 ${SQUADS[index].join("、")} 過不了`).toBe(
          "cleared",
        );
        expect(state.waveIndex).toBe(level.waves.length - 1);
      });
    },
  );

  it.each(LEVELS.slice(0, 3).map((level) => [level.nameZh, level] as const))(
    "%s is forgiving: the typical squad keeps every cake",
    { timeout: 60_000 },
    (_name, level) => {
      expect(median(runs(level).map(cakesKept))).toBe(12);
    },
  );

  it(
    "does not hand out a flawless run on the last four levels every time",
    { timeout: 120_000 },
    () => {
      const flawless = LEVELS.slice(-4)
        .flatMap(runs)
        .filter(isThreeStars).length;

      // 量到 14／24。充能加快之前是 23／24；門檻留兩場的餘裕。
      expect(flawless).toBeLessThanOrEqual(16);
    },
  );

  it(
    "keeps ultimates worth pressing on the final level",
    { timeout: 60_000 },
    () => {
      const finale = LEVELS[LEVELS.length - 1];
      const withUltimates = runs(finale);

      SQUADS.forEach((squad, index) => {
        const without = playThrough(finale, squad, { useUltimates: false });
        expect(
          cakesKept(withUltimates[index]),
          `隊伍 ${squad.join("、")} 按了絕招反而守得比較差`,
        ).toBeGreaterThanOrEqual(cakesKept(without));
      });
    },
  );
});
