import { describe, expect, it } from "vitest";
import {
  cakesKept,
  everyDefaultSquad,
  playThrough,
  rotateSquad,
} from "./testBot";
import { LEVELS } from "../data/levels";
import type { BattleState, LevelSpec } from "../types";

/**
 * 完全不按絕招時的平衡護欄——不知道絕招是什麼、也不會按的小孩玩到的遊戲。
 *
 * 每一關跑六支預設隊伍（六隻班底挑五隻），結果是確定的。完整的量測是每關
 * 6 支隊伍 × 5 種擺放順序；測試只跑每支隊伍的第一種順序，門檻照那 6 場訂。
 *
 * 目標：
 * - 第 1–7 關每支隊伍都過得了，第一關一塊不掉。
 * - 第 8–12 關大約四分之三的場次過得了（30 場的量測：輸 3、4、0、6、4 場），
 *   而且沒有哪支隊伍是「怎麼擺都輸」。
 * - 難度大致一路往上，中間沒有突然變簡單的關卡。
 */

const SQUADS = everyDefaultSquad();
const EARLY = LEVELS.slice(0, 7);
const LATE = LEVELS.slice(7);

const cache = new Map<string, BattleState[]>();
function runs(level: LevelSpec): BattleState[] {
  let found = cache.get(level.id);
  if (!found) {
    found = SQUADS.map((squad) =>
      playThrough(level, squad, { useUltimates: false }),
    );
    cache.set(level.id, found);
  }
  return found;
}

const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
const meanCakes = (level: LevelSpec) => mean(runs(level).map(cakesKept));

describe("without ever touching an ultimate", () => {
  it("keeps every cake on the first level", { timeout: 60_000 }, () => {
    for (const state of runs(LEVELS[0])) {
      expect(cakesKept(state)).toBe(12);
    }
  });

  it.each(EARLY.map((level) => [level.nameZh, level] as const))(
    "%s can be cleared whichever five default pets are picked",
    { timeout: 60_000 },
    (_name, level) => {
      runs(level).forEach((state, index) => {
        expect(state.phase, `隊伍 ${SQUADS[index].join("、")} 過不了`).toBe(
          "cleared",
        );
      });
    },
  );

  it.each(LATE.map((level) => [level.nameZh, level] as const))(
    "%s is cleared by most squads, and no squad loses however it is ordered",
    { timeout: 120_000 },
    (_name, level) => {
      const lost = runs(level)
        .map((state, index) => ({ state, squad: SQUADS[index] }))
        .filter(({ state }) => state.phase !== "cleared");

      // 六支裡最多兩支輸（量到的是 1、1、0、2、1）。
      expect(lost.length).toBeLessThanOrEqual(2);

      // 輸的那幾支換個擺放順序要過得了——不能是「這支隊伍注定過不了」。
      for (const { squad } of lost) {
        const rescued = [1, 2, 3, 4].some(
          (by) =>
            playThrough(level, rotateSquad(squad, by), { useUltimates: false })
              .phase === "cleared",
        );
        expect(rescued, `隊伍 ${squad.join("、")} 怎麼擺都輸`).toBe(true);
      }
    },
  );

  it(
    "loses at most about a quarter of the runs on the last five levels",
    { timeout: 120_000 },
    () => {
      const all = LATE.flatMap(runs);
      const lost = all.filter((state) => state.phase !== "cleared").length;

      // 30 場量到輸 5 場。
      expect(all).toHaveLength(30);
      expect(lost).toBeLessThanOrEqual(7);
    },
  );

  it(
    "gets harder through the campaign instead of dipping",
    { timeout: 180_000 },
    () => {
      const early = mean(EARLY.slice(1).map(meanCakes));
      const late = mean(LATE.map(meanCakes));

      // 第一關最簡單；第 2–7 關平均守住九塊多，第 8–12 關七塊多。
      expect(meanCakes(LEVELS[0])).toBeGreaterThan(early);
      expect(early).toBeGreaterThan(late + 1);

      // 後段沒有哪一關比前段的平均還好守（改動前第 9、10 關幾乎滿蛋糕）。
      for (const level of LATE) {
        expect(
          meanCakes(level),
          `${level.nameZh} 比前段的關卡還好守`,
        ).toBeLessThan(early);
      }
    },
  );

  it(
    "never reports a clear on the same frame the last cake is stolen",
    { timeout: 180_000 },
    () => {
      // 最後一隻怪同時「離場」與「打穿櫃檯」時，結果必須算輸。
      for (const level of LEVELS) {
        for (const state of runs(level)) {
          if (state.phase === "cleared") {
            expect(
              state.cakes,
              `${level.nameZh} 在蛋糕歸零時被判定通關`,
            ).toBeGreaterThan(0);
          }
        }
      }
    },
  );
});
