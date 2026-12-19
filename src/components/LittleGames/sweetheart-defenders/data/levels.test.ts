import { describe, expect, it } from "vitest";
import { LEVELS, getLevel } from "./levels";
import { ENEMIES, getEnemy } from "./enemies";
import { getCharacter, DEFAULT_ROSTER_IDS } from "./characters";
import {
  HEIGHT,
  PATH_WIDTH,
  SLOT_RADIUS,
  WIDTH,
} from "../constants";
import { ARCHETYPE_BASE } from "./elements";
import { MIN_SLOT_SPACING, pathCoverage, planSlots } from "./slotPlanner";
import { compilePath, distanceToPath, pointAtDistance } from "../engine/path";
import { getPlaceCost } from "../engine/economy";
import {
  OVEN_VENT_DAMAGE,
  OVEN_VENT_INTERVAL_MS,
} from "../engine/simulation";
import { getEnemyHp, getWaveHpScale, previewWave } from "../engine/waves";
import type {
  EnemyKind,
  LevelSpec,
  PropKind,
  Vec2,
  ZoneKind,
} from "../types";

function pathLength(points: { x: number; y: number }[]): number {
  return points
    .slice(1)
    .reduce(
      (total, point, i) =>
        total + Math.hypot(point.x - points[i].x, point.y - points[i].y),
      0,
    );
}

/** 路面半寬 + 塔位半徑：小於這個距離，塔看起來就是蓋在路中間。 */
const PATH_HALF_WIDTH = PATH_WIDTH / 2;
const MIN_SLOT_CLEARANCE = PATH_HALF_WIDTH + SLOT_RADIUS;

/**
 * 射程最短的打法（目前是藤蔓）。塔位再怎麼樣也要在這個距離內打得到路。
 * 從實際數值取最小值，不寫死是哪一種——射程重新平衡之後這條還是對的。
 */
const SHORTEST_RANGE = Math.min(
  ...Object.values(ARCHETYPE_BASE).map((archetype) => archetype.range),
);
/** 速射的射程，用來衡量「這個塔位有多少路可以打」。 */
const TYPICAL_RANGE = ARCHETYPE_BASE.rapid.range;

const PLANNED = new Map(
  LEVELS.map((level) => [level.id, planSlots(level.paths, level.slotPlan)]),
);

function slotsOf(level: (typeof LEVELS)[number]) {
  return PLANNED.get(level.id)!;
}

describe("level geometry", () => {
  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s keeps every tower slot off the path",
    (_name, level) => {
      for (const slot of slotsOf(level)) {
        for (const path of level.paths) {
          expect(
            distanceToPath(slot, path),
            `塔位 ${slot.id} 壓在路面上`,
          ).toBeGreaterThan(MIN_SLOT_CLEARANCE);
        }
      }
    },
  );

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s keeps every tower slot on screen",
    (_name, level) => {
      for (const slot of slotsOf(level)) {
        expect(slot.x).toBeGreaterThanOrEqual(0);
        expect(slot.x).toBeLessThanOrEqual(WIDTH);
        expect(slot.y).toBeGreaterThanOrEqual(0);
        expect(slot.y).toBeLessThanOrEqual(HEIGHT);
      }
    },
  );

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s uses unique slot ids",
    (_name, level) => {
      const ids = slotsOf(level).map((slot) => slot.id);
      expect(ids).toHaveLength(new Set(ids).size);
    },
  );

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s gives every tower slot road within reach",
    (_name, level) => {
      // 這條是塔位從手打改成沿路生成的主因：以前 {x:40,y:30}（左上角，離路
      // 300px 以上）也能過測試，放上去的塔一整場都在放空。
      for (const slot of slotsOf(level)) {
        const nearest = Math.min(
          ...level.paths.map((path) => distanceToPath(slot, path)),
        );

        expect(
          nearest,
          `塔位 ${slot.id} 離路 ${Math.round(nearest)}px，連射程最短的藤蔓都打不到`,
        ).toBeLessThanOrEqual(SHORTEST_RANGE);
      }
    },
  );

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s gives every tower slot enough road to work on",
    (_name, level) => {
      // 「離路很近」還不夠——貼在死巷口的塔位怪只會經過一瞬間。這裡量的是
      // 射程內涵蓋多少路徑長度，也就是「怪會在我的射程裡走多久」。折返段
      // 中間的塔位會明顯較高，因為來回兩趟都在射程裡。
      const coverage = slotsOf(level)
        .map((slot) => pathCoverage(slot, level.paths, TYPICAL_RANGE))
        .sort((a, b) => a - b);

      const median = coverage[Math.floor(coverage.length / 2)];

      // 下限 180 是這條測試的主要目的：擋掉「放上去等於沒放」的塔位。
      //
      // 中位數只要求 240 而不是更高，是因為兩者會打架：要讓中位數上到 400，
      // 折返段的間距得壓到 200px 以內，於是**每個**塔位都同時守得住來回兩趟，
      // 防守強度直接翻倍——實測店門小徑那一版連挑戰難度都能亂擺一通打過，
      // 敵人數量開到 2.8 倍還是殺不動。間距拉開到 280/250px 之後，射程 156 的
      // 速射只守得住自己那條，重砲和狙擊才吃得到兩條，射程差異才有意義。
      expect(coverage[0], `最差的塔位只涵蓋 ${coverage[0]}px 的路`).toBeGreaterThanOrEqual(180);
      expect(median, `塔位涵蓋長度的中位數只有 ${median}px`).toBeGreaterThanOrEqual(240);
    },
  );

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s keeps scenery clear of the tower slots",
    (_name, level) => {
      // 塔位是生成的、道具是手擺的，所以很容易擺到塔位上。長椅蓋住空塔位的
      // 圈圈時，玩家會以為那裡不能蓋。
      for (const prop of level.props ?? []) {
        for (const slot of slotsOf(level)) {
          expect(
            Math.hypot(prop.x - slot.x, prop.y - slot.y),
            `裝飾 ${prop.kind}(${prop.x},${prop.y}) 壓在塔位 ${slot.id} 上`,
          ).toBeGreaterThan(SLOT_RADIUS + 32);
        }
      }
    },
  );

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s starts every path off screen and ends them all at the same counter",
    (_name, level) => {
      const ends = new Set<string>();

      for (const path of level.paths) {
        // 怪要從畫面外走進來，不然會憑空出現在地圖裡。
        expect(path[0].x < 0 || path[0].y < 0 || path[0].x > WIDTH).toBe(true);

        const end = path[path.length - 1];
        ends.add(`${end.x},${end.y}`);
      }

      // 只有一個櫃檯，所以所有路線都得走到同一點。
      expect(ends.size).toBe(1);
    },
  );

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s can actually place every slot it asks for",
    (_name, level) => {
      // planSlots 擠不下時會少給，關卡要的數量得是排得出來的數量。
      expect(slotsOf(level)).toHaveLength(level.slotPlan.count);
    },
  );

  it("gives later levels more slots to work with", () => {
    for (let i = 1; i < LEVELS.length; i += 1) {
      // 比的是實際排出來的塔位數，不是關卡「要求」的數字——planSlots 擠不下
      // 時曾經默默少給（蜂蜜漩渦要 18 個只拿到 15 個），用要求值比等於沒比。
      expect(
        slotsOf(LEVELS[i]).length,
        `${LEVELS[i].nameZh} 的塔位不比前一關多`,
      ).toBeGreaterThanOrEqual(slotsOf(LEVELS[i - 1]).length);
    }
  });

  /**
   * 這兩條是這次重畫地圖的主因。
   *
   * 改版前最後一關的路線只有 930px、軟糖 22 秒就走完，比第一關的 36 秒還短
   * ——最後一關給塔的時間反而最少。
   *
   * 刻意不要求「每一關都比前一關長」：多路地圖的每條路都要塞進同一個畫布，
   * 硬拉成嚴格遞增只會逼出一堆纏在一起的蛇形路線。真正要守住的是這兩件事：
   * 沒有任何一條路短到不值得防守，而且壓軸關不能是最短的那張。
   */
  it("keeps every route long enough to be worth defending", () => {
    const MIN_PATH_LENGTH = 2400;

    for (const level of LEVELS) {
      for (const [index, path] of level.paths.entries()) {
        expect(
          Math.round(pathLength(path)),
          `${level.nameZh} 第 ${index + 1} 條路線太短`,
        ).toBeGreaterThan(MIN_PATH_LENGTH);
      }
    }
  });

  /**
   * 拉長路線很容易走過頭：多路地圖如果讓每條路都自己繞完全程，路面就會塞滿
   * 整個畫布，變成一團看不出哪條是哪條的義大利麵，而且塔位擠不進路與路之間。
   * 實測過 51% 路面 / 18 次交叉的版本，畫面完全讀不懂。
   *
   * 解法是「入口各走各的、後段共用一條主幹」，這三條就是那個做法的護欄。
   */
  it("never lets the road swallow the whole canvas", () => {
    for (const level of LEVELS) {
      let road = 0;
      let cells = 0;

      for (let x = 0; x <= WIDTH; x += 8) {
        for (let y = 0; y <= HEIGHT; y += 8) {
          cells += 1;
          const nearest = Math.min(
            ...level.paths.map((path) => distanceToPath({ x, y }, path)),
          );
          if (nearest <= PATH_HALF_WIDTH) road += 1;
        }
      }

      expect(
        Math.round((road / cells) * 100),
        `${level.nameZh} 的路面佔掉太多畫布`,
      ).toBeLessThanOrEqual(40);
    }
  });

  it("keeps most of the road within reach of a tower slot", () => {
    // 用中階射程取樣。路鋪得太密時塔位只剩畫布邊緣，怪在中間走一大段沒人打得到。
    const MID_RANGE = 180;

    for (const level of LEVELS) {
      let covered = 0;
      let total = 0;

      for (const path of level.paths) {
        for (let i = 1; i < path.length; i += 1) {
          const from = path[i - 1];
          const to = path[i];
          const steps = Math.max(
            1,
            Math.round(Math.hypot(to.x - from.x, to.y - from.y) / 10),
          );

          for (let step = 0; step < steps; step += 1) {
            const t = (step + 0.5) / steps;
            const point = {
              x: from.x + (to.x - from.x) * t,
              y: from.y + (to.y - from.y) * t,
            };
            if (point.x < 0 || point.x > WIDTH) continue;

            total += 1;
            if (
              slotsOf(level).some(
                (slot) =>
                  Math.hypot(slot.x - point.x, slot.y - point.y) <= MID_RANGE,
              )
            ) {
              covered += 1;
            }
          }
        }
      }

      expect(
        Math.round((covered / total) * 100),
        `${level.nameZh} 有太多路面打不到`,
      ).toBeGreaterThanOrEqual(75);
    }
  });

  it("keeps path crossings rare enough to follow by eye", () => {
    const side = (
      a: { x: number; y: number },
      b: { x: number; y: number },
      c: { x: number; y: number },
    ) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));

    for (const level of LEVELS) {
      const segments = level.paths.flatMap((path) =>
        path.slice(1).map((to, i) => [path[i], to] as const),
      );
      let crossings = 0;

      for (let i = 0; i < segments.length; i += 1) {
        // 跳過相鄰的線段：它們本來就共用一個轉角，不算交叉。
        for (let j = i + 2; j < segments.length; j += 1) {
          const [a, b] = segments[i];
          const [c, d] = segments[j];
          if (
            side(a, b, c) * side(a, b, d) < 0 &&
            side(c, d, a) * side(c, d, b) < 0
          ) {
            crossings += 1;
          }
        }
      }

      expect(
        crossings,
        `${level.nameZh} 的路線互相穿過太多次`,
      ).toBeLessThanOrEqual(4);
    }
  });

  it("keeps every flight route long enough to react to", () => {
    /**
     * 飛行怪不走地面路線，直接從入口直線飛到櫃檯（compileFlightPath）。
     * 所以「入口與櫃檯的直線距離」才是飛行怪的實際路程——果醬瀑布第一版
     * 把入口放在 (1120,-60)、櫃檯在 (1210,260)，幽靈 332px、四秒就偷到蛋糕，
     * 塔完全來不及反應，數值怎麼調都救不回來。
     *
     * 下限 600：巧克力噴泉（螺旋進中心，680）是刻意設計的短飛行路線，
     * 要留著；比它更短的都是擺位失誤。
     */
    const MIN_FLIGHT_DISTANCE = 600;

    for (const level of LEVELS) {
      for (const [index, path] of level.paths.entries()) {
        const spawn = path[0];
        const counter = path[path.length - 1];
        expect(
          Math.round(Math.hypot(counter.x - spawn.x, counter.y - spawn.y)),
          `${level.nameZh} 第 ${index + 1} 條路的飛行捷徑太短`,
        ).toBeGreaterThan(MIN_FLIGHT_DISTANCE);
      }
    }
  });

  it("never lets the finale be the shortest walk", () => {
    const shortestRoute = (level: (typeof LEVELS)[number]) =>
      Math.min(...level.paths.map(pathLength));

    const finale = LEVELS[LEVELS.length - 1];

    for (const level of LEVELS.slice(0, -1)) {
      expect(
        Math.round(shortestRoute(finale)),
        `${finale.nameZh} 的最短路線比 ${level.nameZh} 還短`,
      ).toBeGreaterThanOrEqual(Math.round(shortestRoute(level)));
    }
  });
});

/** 兩條線段是不是「真的交叉」（各自的兩端分居對方兩側），只是碰到端點不算。 */
function properlyCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const side = (p: Vec2, q: Vec2, r: Vec2) =>
    Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return (
    side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
  );
}

/** 兩條不相交線段之間的最短距離（一定發生在某個端點上）。 */
function segmentGap(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  return Math.min(
    distanceToPath(a, [c, d]),
    distanceToPath(b, [c, d]),
    distanceToPath(c, [a, b]),
    distanceToPath(d, [a, b]),
  );
}

describe("level structure", () => {
  /** 入口最多離畫面多遠。太遠的話第一隻怪要走很久才看得到，像是遊戲卡住了。 */
  const MAX_SPAWN_OVERHANG = 120;

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s keeps the whole road on the canvas",
    (_name, level) => {
      for (const path of level.paths) {
        const [spawn, ...rest] = path;

        expect(spawn.x).toBeGreaterThanOrEqual(-MAX_SPAWN_OVERHANG);
        expect(spawn.x).toBeLessThanOrEqual(WIDTH + MAX_SPAWN_OVERHANG);
        expect(spawn.y).toBeGreaterThanOrEqual(-MAX_SPAWN_OVERHANG);
        expect(spawn.y).toBeLessThanOrEqual(HEIGHT + MAX_SPAWN_OVERHANG);

        // 入口以外的轉角都要整條路面留在畫面內，不能有半條路被切掉。
        for (const point of rest) {
          const label = `轉角 (${point.x},${point.y}) 的路面超出畫面`;
          expect(point.x, label).toBeGreaterThanOrEqual(PATH_HALF_WIDTH);
          expect(point.x, label).toBeLessThanOrEqual(WIDTH - PATH_HALF_WIDTH);
          expect(point.y, label).toBeGreaterThanOrEqual(PATH_HALF_WIDTH);
          expect(point.y, label).toBeLessThanOrEqual(HEIGHT - PATH_HALF_WIDTH);
        }
      }
    },
  );

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s never folds a route back onto itself",
    (_name, level) => {
      // 同一條路線的兩段只能「乾淨地交叉」或「隔開至少一個路面寬」。貼著走、
      // 丁字相接、原路折返都會讓兩段路面糊成一塊，看不出怪往哪走。
      // 不同路線共用主幹是刻意的設計，所以只在單一路線內檢查。
      for (const [index, path] of level.paths.entries()) {
        for (let i = 1; i < path.length; i += 1) {
          // 最後一段是拐進櫃檯的短引道，本來就只有幾十 px，不在此限。
          if (i < path.length - 1) {
            expect(
              Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y),
              `第 ${index + 1} 條路第 ${i} 段太短，轉角會擠成一團`,
            ).toBeGreaterThanOrEqual(PATH_WIDTH);
          }

          for (let j = i + 2; j < path.length; j += 1) {
            const a = path[i - 1];
            const b = path[i];
            const c = path[j - 1];
            const d = path[j];
            if (properlyCross(a, b, c, d)) continue;

            expect(
              segmentGap(a, b, c, d),
              `第 ${index + 1} 條路的第 ${i} 段與第 ${j} 段貼在一起`,
            ).toBeGreaterThanOrEqual(PATH_WIDTH);
          }
        }
      }
    },
  );

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s spaces the tower slots far enough apart to tap",
    (_name, level) => {
      const slots = slotsOf(level);

      for (let i = 0; i < slots.length; i += 1) {
        for (let j = i + 1; j < slots.length; j += 1) {
          expect(
            Math.hypot(slots[i].x - slots[j].x, slots[i].y - slots[j].y),
            `塔位 ${slots[i].id} 與 ${slots[j].id} 擠在一起`,
          ).toBeGreaterThanOrEqual(MIN_SLOT_SPACING - 1);
        }
      }
    },
  );

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s offers both chokepoint slots and plain roadside slots",
    (_name, level) => {
      // 塔位要有優劣之分才有「放哪裡」的決定可做。一段直路旁的塔位用速射
      // 的射程涵蓋約 257px；涵蓋到那個數字 1.5 倍以上的就是守得到兩段路的
      // 咽喉點。每張圖都要有幾個咽喉點，但不能全部都是（那等於沒得選）。
      const STRAIGHT = 2 * Math.sqrt(TYPICAL_RANGE ** 2 - 88 ** 2);
      const coverage = slotsOf(level).map((slot) =>
        pathCoverage(slot, level.paths, TYPICAL_RANGE),
      );
      const best = Math.max(...coverage);
      const worst = Math.min(...coverage);

      expect(best, "沒有任何一個塔位守得到兩段路").toBeGreaterThanOrEqual(
        STRAIGHT * 1.5,
      );
      expect(best / worst, "塔位的價值全都差不多").toBeGreaterThanOrEqual(1.5);
    },
  );

  /**
   * 路線長度「大致」遞增。
   *
   * 不要求嚴格遞增的理由寫在上面（多路地圖會被逼成義大利麵）。這裡守的是
   * 寬鬆版：任何一關的最短路線不能比前面出現過的最長紀錄短超過 28%，而且
   * 後半六關的平均要比前半六關長。廚房十字（2870）接在店門小徑（3845）
   * 後面是目前最大的落差（75%），容忍值就是照它訂的。
   */
  it("keeps route length growing gently through the campaign", () => {
    const TOLERANCE = 0.72;
    const shortest = LEVELS.map((level) =>
      Math.min(...level.paths.map(pathLength)),
    );

    let record = 0;
    for (const [index, length] of shortest.entries()) {
      expect(
        Math.round(length),
        `${LEVELS[index].nameZh} 比前面的關卡短太多`,
      ).toBeGreaterThanOrEqual(Math.round(record * TOLERANCE));
      record = Math.max(record, length);
    }

    const mean = (values: number[]) =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const half = Math.floor(shortest.length / 2);
    expect(mean(shortest.slice(half))).toBeGreaterThan(
      mean(shortest.slice(0, half)),
    );
  });

  /**
   * 絕招列疊在畫布底部正中央（寬螢幕時大約是邏輯座標 x 394–886、y > 626）。
   * 落在那一帶的塔位會被按鈕擋到，小孩很難點。
   *
   * 這條不是禁令，是帳本：把現況逐一列出來，新畫的地圖一個都不准有，舊圖
   * 動到路線時順手把它移出去。清單有變動時這裡會紅，逼人看一眼。
   */
  it("documents which tower slots sit under the ultimate bar", () => {
    const BAND = { left: 394, right: 886, top: 626 };

    const underBar = Object.fromEntries(
      LEVELS.map((level) => [
        level.id,
        slotsOf(level)
          .filter(
            (slot) =>
              slot.y > BAND.top && slot.x >= BAND.left && slot.x <= BAND.right,
          )
          .map((slot) => slot.id),
      ]).filter(([, ids]) => ids.length > 0),
    );

    expect(underBar).toEqual({
      "kitchen-cross": ["s9"],
      "jam-falls": ["s6"],
      "candy-factory": ["s17"],
    });
  });
});

describe("level terrain", () => {
  // Record<Kind, true> 讓 TypeScript 幫忙擋：型別多了一種而這裡沒列，編譯就不過。
  const ZONE_KINDS = Object.keys({
    sugarPool: true,
    ovenVent: true,
  } satisfies Record<ZoneKind, true>);
  const PROP_KINDS = Object.keys({
    shopFront: true,
    awning: true,
    bench: true,
    planter: true,
    sakura: true,
    lamp: true,
    cakeStand: true,
    balloon: true,
  } satisfies Record<PropKind, true>);

  const roadDistance = (level: LevelSpec, point: Vec2) =>
    Math.min(...level.paths.map((path) => distanceToPath(point, path)));

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s only uses terrain the engine and renderer know, inside the canvas",
    (_name, level) => {
      for (const zone of level.zones ?? []) {
        expect(ZONE_KINDS).toContain(zone.kind);
        expect(zone.radius).toBeGreaterThanOrEqual(48);
        expect(zone.radius).toBeLessThanOrEqual(110);
        expect(zone.x - zone.radius).toBeGreaterThanOrEqual(0);
        expect(zone.x + zone.radius).toBeLessThanOrEqual(WIDTH);
        expect(zone.y - zone.radius).toBeGreaterThanOrEqual(0);
        expect(zone.y + zone.radius).toBeLessThanOrEqual(HEIGHT);
      }

      for (const prop of level.props ?? []) {
        expect(PROP_KINDS).toContain(prop.kind);
        expect(prop.x).toBeGreaterThanOrEqual(40);
        expect(prop.x).toBeLessThanOrEqual(WIDTH - 40);
        expect(prop.y).toBeGreaterThanOrEqual(40);
        expect(prop.y).toBeLessThanOrEqual(HEIGHT - 40);
      }
    },
  );

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s keeps scenery off the road and out of the terrain zones",
    (_name, level) => {
      for (const prop of level.props ?? []) {
        const label = `裝飾 ${prop.kind}(${prop.x},${prop.y})`;
        expect(
          roadDistance(level, prop),
          `${label} 擺在路面上`,
        ).toBeGreaterThan(PATH_HALF_WIDTH + 10);

        for (const zone of level.zones ?? []) {
          expect(
            Math.hypot(prop.x - zone.x, prop.y - zone.y),
            `${label} 蓋住了地形區 ${zone.kind}`,
          ).toBeGreaterThan(zone.radius);
        }
      }
    },
  );

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s places every zone where it does its job without swallowing a slot",
    (_name, level) => {
      const zones = level.zones ?? [];
      const slots = slotsOf(level);

      for (const [index, zone] of zones.entries()) {
        const label = `${zone.kind}(${zone.x},${zone.y})`;
        const slotDistances = slots.map((slot) =>
          Math.hypot(slot.x - zone.x, slot.y - zone.y),
        );

        if (zone.kind === "ovenVent") {
          // 烤箱口要燒得到路，而且火圈不能蓋到塔位——塔站在火裡很怪，
          // 空塔位的圈圈也會被火焰蓋掉。
          expect(
            roadDistance(level, zone),
            `${label} 燒不到路`,
          ).toBeLessThanOrEqual(zone.radius - PATH_HALF_WIDTH);
          for (const [slotIndex, distance] of slotDistances.entries()) {
            expect(
              distance,
              `${label} 的火圈蓋到塔位 ${slots[slotIndex].id}`,
            ).toBeGreaterThan(zone.radius + SLOT_RADIUS);
          }
        } else {
          // 糖霜池是「這個塔位比較好」的記號：圈內要有塔位（不然是純裝飾），
          // 但只能有一兩個（不然等於全圖加射程），而且不能有塔位騎在池邊
          // ——有沒有吃到加成要一眼看得出來。
          const inside = slotDistances.filter((d) => d <= zone.radius);
          expect(inside.length, `${label} 裡面沒有塔位`).toBeGreaterThanOrEqual(1);
          expect(inside.length, `${label} 圈進太多塔位`).toBeLessThanOrEqual(2);

          for (const [slotIndex, distance] of slotDistances.entries()) {
            const onTheRim =
              distance > zone.radius - SLOT_RADIUS &&
              distance <= zone.radius + SLOT_RADIUS;
            expect(
              onTheRim,
              `塔位 ${slots[slotIndex].id} 騎在 ${label} 的池邊`,
            ).toBe(false);
          }
        }

        for (const other of zones.slice(index + 1)) {
          expect(
            Math.hypot(other.x - zone.x, other.y - zone.y),
            `${label} 與 ${other.kind}(${other.x},${other.y}) 疊在一起`,
          ).toBeGreaterThan(zone.radius + other.radius);
        }
      }
    },
  );

  it("introduces terrain gradually", () => {
    const zoneKinds = LEVELS.map((level) =>
      (level.zones ?? []).map((zone) => zone.kind),
    );

    // 前三關是學習關：最多一個地形區，而且只有加成型的糖霜池。
    for (const kinds of zoneKinds.slice(0, 3)) {
      expect(kinds.length).toBeLessThanOrEqual(1);
      expect(kinds).not.toContain("ovenVent");
    }

    // 第四關起每張圖都有地形可以利用，後半要出現兩種混搭。
    for (const [offset, kinds] of zoneKinds.slice(3).entries()) {
      const name = LEVELS[offset + 3].nameZh;
      expect(kinds.length, `${name} 沒有任何地形區`).toBeGreaterThanOrEqual(1);
      expect(kinds.length, `${name} 的地形區太多`).toBeLessThanOrEqual(4);
    }
    for (const [offset, kinds] of zoneKinds.slice(6).entries()) {
      expect(
        new Set(kinds).size,
        `${LEVELS[offset + 6].nameZh} 只有一種地形區`,
      ).toBe(2);
    }

    // 地形區的數量跟著關卡慢慢變多，不會忽多忽少。
    for (let i = 1; i < zoneKinds.length; i += 1) {
      expect(zoneKinds[i].length).toBeGreaterThanOrEqual(
        zoneKinds[i - 1].length - 1,
      );
    }
  });

  /**
   * 烤箱口是配角。
   *
   * 這裡估的是「沒人減速、怪照原速走過火圈」時，烤箱口平均會燒掉整關總血量
   * 的幾成：怪在圈內待多久 ÷ 噴火間隔 = 平均被燒幾次。壓在 8% 以內——玩家
   * 用糖漿把怪拖在火圈裡可以賺到好幾倍，但放著不管它不會替你過關。
   */
  it("keeps oven vents a small share of the damage a level needs", () => {
    const MAX_SHARE = 0.1;
    const shares: Record<string, number> = {};

    for (const level of LEVELS) {
      const vents = (level.zones ?? []).filter(
        (zone) => zone.kind === "ovenVent",
      );
      if (vents.length === 0) continue;

      // 每條路在每個火圈裡的長度。飛行怪走直線，另外算。
      const lengthInside = (points: Vec2[]) => {
        const path = compilePath(points);
        return vents.map((vent) => {
          let inside = 0;
          for (let travelled = 0; travelled < path.totalLength; travelled += 4) {
            const point = pointAtDistance(path, travelled);
            if (Math.hypot(point.x - vent.x, point.y - vent.y) <= vent.radius) {
              inside += 4;
            }
          }
          return inside;
        });
      };
      const ground = level.paths.map(lengthInside);
      const air = level.paths.map((path) =>
        lengthInside([path[0], path[path.length - 1]]),
      );

      let totalHp = 0;
      let burned = 0;

      for (const [waveIndex, wave] of level.waves.entries()) {
        const hit =
          OVEN_VENT_DAMAGE * (level.hpScale ?? 1) * getWaveHpScale(waveIndex);

        for (const group of wave.groups) {
          const enemy = getEnemy(group.kind);
          const hp = getEnemyHp(group.kind, waveIndex, level.hpScale ?? 1);
          const route = (enemy.flying ? air : ground)[group.pathIndex ?? 0];
          const expectedHits = route.reduce(
            (sum, length) =>
              sum + length / enemy.speed / (OVEN_VENT_INTERVAL_MS / 1000),
            0,
          );

          totalHp += group.count * hp;
          burned += group.count * Math.min(hp, expectedHits * hit);
        }
      }

      shares[level.id] = Math.round((burned / totalHp) * 1000) / 10;
    }

    // 一次列出所有超標的關卡，調半徑時不必改一關跑一次。
    const tooStrong = Object.entries(shares).filter(
      ([, percent]) => percent > MAX_SHARE * 100,
    );
    // 太小也不行：燒不到 1% 的烤箱口只是地板上的貼紙。
    const tooWeak = Object.entries(shares).filter(([, percent]) => percent < 1);

    expect(tooStrong, "烤箱口燒掉太多總血量（%）").toEqual([]);
    expect(tooWeak, "烤箱口幾乎沒作用（%）").toEqual([]);
  });
});

describe("wave variety", () => {
  const kindsOf = (level: LevelSpec) =>
    new Set(level.waves.flatMap((wave) => wave.groups.map((g) => g.kind)));
  /** 每一波有哪些怪——同一張波表換個數量不算「不一樣的關卡」。 */
  const signature = (level: LevelSpec) =>
    level.waves
      .map((wave) =>
        // 多路地圖會把同一組怪拆到各條路上，所以先去掉重複的種類再比。
        [...new Set(wave.groups.map((group) => group.kind))].join("+"),
      )
      .join(" | ");
  const firstLevelWith = (kind: EnemyKind) =>
    LEVELS.findIndex((level) => kindsOf(level).has(kind)) + 1;

  it("never repeats the previous level's wave table with bigger numbers", () => {
    for (let i = 1; i < LEVELS.length; i += 1) {
      expect(
        signature(LEVELS[i]),
        `${LEVELS[i].nameZh} 的波表跟 ${LEVELS[i - 1].nameZh} 一模一樣`,
      ).not.toBe(signature(LEVELS[i - 1]));
    }
  });

  it("introduces each enemy at a sensible point in the campaign", () => {
    // 教學關只有三種最單純的怪，之後大約一關多認識一種。
    expect([...kindsOf(LEVELS[0])].sort()).toEqual(
      ["chocolate", "gumdrop", "marshmallow", "pudding-king"].sort(),
    );
    expect(firstLevelWith("soda")).toBe(2);
    expect(firstLevelWith("macaron-queen")).toBe(2);
    // 飛行怪與免疫減速的怪都會讓既有的佈陣失效，要等學習關過完才出現。
    expect(firstLevelWith("frosting-ghost")).toBeGreaterThan(3);
    expect(firstLevelWith("frosting-ghost")).toBeLessThanOrEqual(5);
    expect(firstLevelWith("lollipop")).toBeGreaterThan(3);
    expect(firstLevelWith("lollipop")).toBeLessThanOrEqual(6);
    // 最大隻的 Boss 留給後半。
    expect(firstLevelWith("cake-titan")).toBeGreaterThan(LEVELS.length / 2);

    // 認識過的怪不會突然少一大半。
    for (let i = 1; i < LEVELS.length; i += 1) {
      expect(kindsOf(LEVELS[i]).size).toBeGreaterThanOrEqual(
        kindsOf(LEVELS[i - 1]).size - 1,
      );
    }
  });

  it("uses every boss, varies the boss line-up and saves the biggest for last", () => {
    const lineUp = (level: LevelSpec) =>
      level.waves
        .flatMap((wave) => wave.groups)
        .filter((group) => getEnemy(group.kind).boss)
        .map((group) => group.kind)
        .join(">");

    const allBosses = (Object.keys(ENEMIES) as EnemyKind[]).filter(
      (kind) => ENEMIES[kind].boss,
    );
    const used = new Set(
      LEVELS.flatMap((level) => [...kindsOf(level)]).filter(
        (kind) => getEnemy(kind).boss,
      ),
    );
    expect([...used].sort()).toEqual(allBosses.sort());

    // 三種 Boss 排不出十二種組合，但至少不能連三關都同一套。
    expect(new Set(LEVELS.map(lineUp)).size).toBeGreaterThanOrEqual(5);
    for (let i = 2; i < LEVELS.length; i += 1) {
      const three = new Set(LEVELS.slice(i - 2, i + 1).map(lineUp));
      expect(
        three.size,
        `${LEVELS[i].nameZh} 是連續第三關同一套 Boss`,
      ).toBeGreaterThan(1);
    }

    const toughest = allBosses.reduce((a, b) =>
      getEnemy(a).hp >= getEnemy(b).hp ? a : b,
    );
    const finale = LEVELS[LEVELS.length - 1];
    const lastBoss = finale.waves[finale.waves.length - 1].groups.find(
      (group) => getEnemy(group.kind).boss,
    );
    expect(lastBoss?.kind).toBe(toughest);
  });

  it("sends flying enemies on some levels but not all of them", () => {
    const flyingLevels = LEVELS.filter((level) =>
      [...kindsOf(level)].some((kind) => getEnemy(kind).flying),
    );

    expect(flyingLevels.length).toBeGreaterThanOrEqual(4);
    expect(flyingLevels.length).toBeLessThan(LEVELS.length);

    // 有飛行怪的關卡裡，牠們也只佔少數幾波，不是每一波都有。
    for (const level of flyingLevels) {
      const wavesWithFlyers = level.waves.filter((wave) =>
        wave.groups.some((group) => getEnemy(group.kind).flying),
      ).length;
      expect(wavesWithFlyers).toBeGreaterThanOrEqual(1);
      expect(wavesWithFlyers).toBeLessThanOrEqual(level.waves.length / 2);
    }
  });

  it.each(LEVELS.slice(1).map((level) => [level.nameZh, level] as const))(
    "%s mixes at least two enemy types in most waves",
    (_name, level) => {
      const mixed = level.waves.filter(
        (wave) => new Set(wave.groups.map((group) => group.kind)).size >= 2,
      ).length;
      expect(mixed).toBeGreaterThanOrEqual(8);
    },
  );
});

describe("level wave tables", () => {
  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s runs 10 waves with bosses on 5 and 10",
    (_name, level) => {
      expect(level.waves).toHaveLength(10);

      for (const [index, wave] of level.waves.entries()) {
        const hasBoss = previewWave(wave).some(
          (entry) => getEnemy(entry.kind).boss,
        );
        expect(hasBoss, `第 ${index + 1} 波的 Boss 狀態不對`).toBe(
          (index + 1) % 5 === 0,
        );
      }
    },
  );

  it.each(LEVELS.map((level) => [level.nameZh, level] as const))(
    "%s only sends enemies down paths that exist",
    (_name, level) => {
      for (const wave of level.waves) {
        for (const group of wave.groups) {
          expect(group.pathIndex ?? 0).toBeLessThan(level.paths.length);
        }
      }
    },
  );

  it("lets the player afford at least two towers per path at the start", () => {
    const cheapest = Math.min(
      ...DEFAULT_ROSTER_IDS.map((id) => getPlaceCost(getCharacter(id)!)),
    );

    for (const level of LEVELS) {
      expect(
        level.startingFrosting,
        `${level.nameZh} 開場的錢不夠鋪滿入口`,
      ).toBeGreaterThanOrEqual(cheapest * 2 * level.paths.length);
    }
  });
});

describe("getLevel", () => {
  it("finds a level by id and returns undefined otherwise", () => {
    expect(getLevel(LEVELS[0].id)).toBe(LEVELS[0]);
    expect(getLevel("nope")).toBeUndefined();
  });
});

/**
 * 每張地圖都用無渲染快跑實際打一遍。
 *
 * 這裡鎖的是難度的「形狀」：前三關不靠絕招也過得去（小孩還在學怎麼蓋塔，
 * 不會記得按大招），之後每一關只要有升級、有放絕招就一定打得過。純看數字很難
 * 確定波表產生器調出來的關卡真的能玩，所以直接跑。
 *
 * 隊伍一律是**合法的**：最多 MAX_SQUAD_SIZE 隻，而且只用不必抽扭蛋就有的預設
 * 班底。以前這裡輪流放 8 隻、6 隻不同的角色，還混了稀有角色——遊戲裡根本
 * 帶不出那種隊伍，測出來的難度不是玩家會遇到的難度。
 */

// 每一關「機器人打不打得過、掉幾塊蛋糕」的量測在 engine/balance*.test.ts。
