import { describe, expect, it } from "vitest";
import { isThreeStars, playThrough } from "./testBot";
import { DEFAULT_ROSTER_IDS } from "../data/characters";
import { LEVELS } from "../data/levels";

/**
 * 「只帶一隻角色」的退化打法，在最後三關拿不到三星。
 *
 * 量四種蓋法：只蓋 4、6、8 座然後把錢全砸在升級（疊高），以及鋪滿每一個
 * 塔位（鋪開）；絕招全開與完全不按各一次。機器人在 testBot.ts。
 *
 * 這條護欄擋過兩種真的發生過的事：
 * - 充能與絕招威力都跟塔數成正比時，鋪滿 Shiro 86 秒三星打完壓軸關。
 * - 重砲還打得到飛行怪時，四到八座升滿的 Chococat 不按絕招就三星打完第
 *   10–12 關（重砲單發最痛、能破甲，連鎖又補上清群）。現在重砲打不到會飛
 *   的，只帶牠一隻就守不住糖霜幽靈那幾波。
 */

const LAST_THREE = LEVELS.slice(-3);
const BUILDS = [4, 6, 8, Infinity] as const;

describe("one character alone on the last three levels", () => {
  it.each(DEFAULT_ROSTER_IDS)(
    "%s never three-stars them, tall or wide, with or without ultimates",
    { timeout: 60_000 },
    (characterId) => {
      for (const level of LAST_THREE) {
        for (const maxTowers of BUILDS) {
          for (const useUltimates of [true, false]) {
            const state = playThrough(level, [characterId], {
              useUltimates,
              maxTowers,
            });

            expect(
              isThreeStars(state),
              `${level.nameZh}：${characterId} × ${
                maxTowers === Infinity ? "鋪滿" : maxTowers
              }（絕招${useUltimates ? "全開" : "不按"}）三星`,
            ).toBe(false);
          }
        }
      }
    },
  );
});

/**
 * 「同一隻便宜角色鋪滿壓軸關、絕招一亮就按」不能是捷徑。
 *
 * 充能速度與絕招威力都跟塔數成正比的年代，19 個塔位全放 Shiro 86 秒就三星
 * 打完；正常的隊伍絕招全開也要四分半以上。
 */
describe("one cheap character on every slot of the finale", () => {
  const FINALE = LEVELS[LEVELS.length - 1];

  it(
    "never clears it faster than a proper squad does",
    { timeout: 60_000 },
    () => {
      const proper = playThrough(FINALE, DEFAULT_ROSTER_IDS.slice(1), {
        useUltimates: true,
      });
      expect(proper.phase).toBe("cleared");

      for (const characterId of DEFAULT_ROSTER_IDS) {
        const state = playThrough(FINALE, [characterId], {
          useUltimates: true,
        });
        if (state.phase !== "cleared") continue;

        expect(state.timeMs, `鋪滿 ${characterId} 衝太快`).toBeGreaterThan(
          4 * 60 * 1000,
        );
        expect(
          state.timeMs,
          `鋪滿 ${characterId} 比正常隊伍還快`,
        ).toBeGreaterThanOrEqual(proper.timeMs);
      }
    },
  );
});
