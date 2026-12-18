import { afterEach, describe, expect, it, vi } from "vitest";
import { MUSHROOM_CONFIG } from "../lib/constants";
import { GRAVITY, HEIGHT, JUMP_SPEED } from "./constants";
import {
  BASE_LEVELS,
  buildLevels,
  extendLevel,
  getFlatRunEnemyOffsets,
  getIslandChainStartY,
  LEVEL_COUNT,
  solidGroundSpans,
  TUTORIAL_LEVEL,
} from "./levels";
import type { Level, Platform } from "./types";
import { type MushroomSettings } from "../lib/types";

// 以固定種子取代 Math.random，讓程序化關卡可重現、測試不飄
const seededRandom = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
};

const withSeed = <T,>(seed: number, fn: () => T): T => {
  const spy = vi.spyOn(Math, "random").mockImplementation(seededRandom(seed));
  try {
    return fn();
  } finally {
    spy.mockRestore();
  }
};

const DEFAULTS: MushroomSettings = { ...MUSHROOM_CONFIG.DEFAULT_SETTINGS };

// 玩家可站立的支撐投影（地面段 + 所有平台頂），合併後檢查間隙
const supportGaps = (level: Level): number => {
  const spans = level.platforms
    .map((p: Platform) => [p.x, p.x + p.w] as const)
    .sort((a, b) => a[0] - b[0]);
  let maxGap = 0;
  let coveredTo = spans[0][0];
  for (const [start, end] of spans) {
    if (start > coveredTo) maxGap = Math.max(maxGap, start - coveredTo);
    coveredTo = Math.max(coveredTo, end);
    if (coveredTo >= level.flag.x) break;
  }
  return maxGap;
};

const groundPieces = (level: Level) =>
  level.platforms.filter((p) => p.y + p.h >= HEIGHT - 0.5);

describe("mushroom BASE_LEVELS（手工關卡）", () => {
  it(`有 ${LEVEL_COUNT} 關且每關有主題與旗子`, () => {
    expect(BASE_LEVELS).toHaveLength(LEVEL_COUNT);
    for (const lvl of BASE_LEVELS) {
      expect(lvl.theme.name).toBeTruthy();
      expect(lvl.flag.x).toBeGreaterThan(900);
    }
  });

  it("出生點（x 40–200）下方一定有地面", () => {
    for (const lvl of [...BASE_LEVELS, TUTORIAL_LEVEL]) {
      const spawnFloor = groundPieces(lvl).some(
        (p) => p.x <= 40 && p.x + p.w >= 200,
      );
      expect(spawnFloor, `${lvl.theme.id} 缺出生地面`).toBe(true);
    }
  });

  it("坑洞不會太寬：支撐間隙 ≤ 240px（可單跳跨越）", () => {
    for (const lvl of BASE_LEVELS) {
      expect(supportGaps(lvl), `${lvl.theme.id} 支撐間隙過大`).toBeLessThanOrEqual(240);
    }
  });

  it("每關敵人都站在支撐物上（不會生成在坑上）", () => {
    for (const lvl of BASE_LEVELS) {
      for (const e of lvl.enemies) {
        const cx = e.x + e.w / 2;
        const footY = e.y + e.h;
        const supported = lvl.platforms.some(
          (p) =>
            cx >= p.x &&
            cx <= p.x + p.w &&
            Math.abs(p.y - footY) <= 2,
        );
        expect(supported, `${lvl.theme.id} 敵人 (${e.x},${e.y}) 懸空`).toBe(true);
      }
    }
  });

  it("浮台高度在可視、可達範圍（y ≥ 120）", () => {
    for (const lvl of BASE_LEVELS) {
      for (const p of lvl.platforms) {
        expect(p.y, `${lvl.theme.id} 平台過高`).toBeGreaterThanOrEqual(120);
      }
    }
  });
});

describe("mushroom buildLevels（程序化尾段）", () => {
  const runs = [1, 42, 20260713];

  it("旗子被延伸到尾段末端，且旗子附近有平地降落帶", () => {
    for (const seed of runs) {
      const levels = withSeed(seed, () => buildLevels(DEFAULTS));
      levels.forEach((lvl, i) => {
        expect(lvl.flag.x).toBeGreaterThan(BASE_LEVELS[i].flag.x + 2000);
        const runway = groundPieces(lvl).some(
          (p) => p.x <= lvl.flag.x - 100 && p.x + p.w >= lvl.flag.x + 200,
        );
        expect(runway, `L${i + 1} 旗前缺降落帶 (seed ${seed})`).toBe(true);
      });
    }
  });

  it("整關支撐間隙 ≤ 240px：從出生點到旗子都能通過", () => {
    for (const seed of runs) {
      const levels = withSeed(seed, () => buildLevels(DEFAULTS));
      levels.forEach((lvl, i) => {
        expect(
          supportGaps(lvl),
          `L${i + 1} 出現不可跨越的坑 (seed ${seed})`,
        ).toBeLessThanOrEqual(240);
      });
    }
  });

  it("敵人數量設定 ×2 會生成更多敵人（同種子比較）", () => {
    const count = (settings: MushroomSettings) =>
      withSeed(7, () => buildLevels(settings)).reduce(
        (acc, lvl) => acc + lvl.enemies.length,
        0,
      );
    const base = count(DEFAULTS);
    const doubled = count({ ...DEFAULTS, enemyMultiplier: 2 });
    expect(doubled).toBeGreaterThan(base);
  });

  it("道具頻率設定 ×2 會在尾段生出額外道具", () => {
    const basePowerups = BASE_LEVELS.reduce(
      (acc, lvl) => acc + lvl.powerups.length,
      0,
    );
    const total = withSeed(7, () =>
      buildLevels({ ...DEFAULTS, powerupFrequency: 2 }),
    ).reduce((acc, lvl) => acc + lvl.powerups.length, 0);
    expect(total).toBeGreaterThan(basePowerups);
  });

  it("flat-run 的高難度敵人仍全部留在 500px 支撐平台內", () => {
    const offsets = getFlatRunEnemyOffsets(9, () => 0.999);

    expect(offsets).toHaveLength(5);
    for (const x of offsets) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + 36).toBeLessThanOrEqual(500);
    }
  });

  it("flat-run 低基數乘上敵人倍率後仍以完整寬度留在自己的平台內", () => {
    // 全部回 0：每輪固定選第一個 pattern（flat-run），而它的基礎敵人數固定為 2。
    vi.spyOn(Math, "random").mockReturnValue(0);
    const base = BASE_LEVELS[LEVEL_COUNT - 1];
    const extraOffset = base.flag.x + 200;
    const level = extendLevel(base, LEVEL_COUNT - 1, {
      ...DEFAULTS,
      enemyMultiplier: 2,
    });
    const flatRunPlatforms = level.platforms.filter(
      (platform) =>
        platform.x >= extraOffset &&
        platform.w === 500 &&
        platform.h === 16,
    );
    // idx=9、random=0 時 flat-run 敵人速度固定為 80 + 9*15；共用的地面巡邏敵
    // 是另一個速度，藉此只檢查屬於 flat-run 平台的 2×2 隻。
    const flatRunSpeed = 80 + (LEVEL_COUNT - 1) * 15;
    const flatRunEnemies = level.enemies.filter(
      (enemy) => enemy.x >= extraOffset && enemy.speed === flatRunSpeed,
    );

    expect(flatRunPlatforms.length).toBeGreaterThan(0);
    expect(flatRunEnemies).toHaveLength(flatRunPlatforms.length * 4);
    for (const enemy of flatRunEnemies) {
      const ownPlatform = flatRunPlatforms.find(
        (platform) =>
          enemy.y + enemy.h === platform.y &&
          enemy.x >= platform.x &&
          enemy.x + enemy.w <= platform.x + platform.w,
      );
      expect(
        ownPlatform,
        `敵人 [${enemy.x}, ${enemy.x + enemy.w}] 超出自己的 flat-run 平台`,
      ).toBeDefined();
    }
  });

  it("island-chain 第一座島不會高於普通跳躍可達範圍", () => {
    const groundY = HEIGHT - 40;
    const maxJumpRise = JUMP_SPEED ** 2 / (2 * GRAVITY);
    const firstIslandY = getIslandChainStartY(HEIGHT - 300);

    expect(groundY - firstIslandY).toBeLessThan(maxJumpRise);
  });
});

// 平台在整個生命週期佔用的範圍（移動平台含完整行程）
const occupiedRect = (p: Platform) => {
  const rx = p.move?.axis === "x" ? p.move.range : 0;
  const ry = p.move?.axis === "y" ? p.move.range : 0;
  return { x: p.x - rx, y: p.y - ry, w: p.w + rx * 2, h: p.h + ry * 2 };
};

const circleHitsRect = (
  c: { x: number; y: number; r: number },
  rect: { x: number; y: number; w: number; h: number },
) => {
  const nx = Math.max(rect.x, Math.min(c.x, rect.x + rect.w));
  const ny = Math.max(rect.y, Math.min(c.y, rect.y + rect.h));
  return (c.x - nx) ** 2 + (c.y - ny) ** 2 < c.r ** 2;
};

describe("mushroom 程序化尾段的道具與金幣", () => {
  it("不會生成在實心平台裡面（多種子、多設定）", () => {
    for (let seed = 1; seed <= 150; seed++) {
      const levels = withSeed(seed, () =>
        buildLevels({ ...DEFAULTS, powerupFrequency: 2 }),
      );
      levels.forEach((lvl, i) => {
        const rects = lvl.platforms.map(occupiedRect);
        for (const pickup of [...lvl.powerups, ...lvl.coins]) {
          const blocked = rects.find((rect) => circleHitsRect(pickup, rect));
          expect(
            blocked,
            `L${i + 1} seed ${seed}：(${pickup.x},${pickup.y}) 卡在平台裡`,
          ).toBeUndefined();
        }
      });
    }
  });
});

describe("mushroom 檢查點", () => {
  it("solidGroundSpans 合併相鄰地面段，橋與彈簧不算地面", () => {
    const groundY = HEIGHT - 40;
    expect(
      solidGroundSpans([
        { x: 0, y: groundY, w: 100, h: 60 },
        { x: 100, y: groundY, w: 50, h: 60 },
        { x: 150, y: groundY, w: 200, h: 14 }, // 橋
        { x: 400, y: groundY, w: 100, h: 60 },
        { x: 420, y: HEIGHT - 56, w: 60, h: 16, kind: "spring" },
      ]),
    ).toEqual([
      [0, 150],
      [400, 500],
    ]);
  });

  it("每關在手工段與尾段接縫附近有一個檢查點", () => {
    for (const seed of [1, 42, 20260713]) {
      const levels = withSeed(seed, () => buildLevels(DEFAULTS));
      levels.forEach((lvl, i) => {
        const seam = BASE_LEVELS[i].flag.x + 200;
        const near = (lvl.checkpoints ?? []).some(
          (cp) => Math.abs(cp - seam) <= 600,
        );
        expect(near, `L${i + 1} 接縫缺檢查點 (seed ${seed})`).toBe(true);
      });
    }
  });

  it("檢查點依序排列，間距不超過約 3000px", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const levels = withSeed(seed, () => buildLevels(DEFAULTS));
      levels.forEach((lvl, i) => {
        const stops = [80, ...(lvl.checkpoints ?? []), lvl.flag.x];
        for (let k = 1; k < stops.length; k++) {
          const gap = stops[k] - stops[k - 1];
          expect(gap, `L${i + 1} seed ${seed} 順序錯誤`).toBeGreaterThan(0);
          expect(gap, `L${i + 1} seed ${seed} 間距過大`).toBeLessThanOrEqual(3000);
        }
      });
    }
  });

  it("檢查點站在實心地面上，重生落點不在坑上也不卡進平台", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const levels = withSeed(seed, () => buildLevels(DEFAULTS));
      levels.forEach((lvl, i) => {
        for (const cp of lvl.checkpoints ?? []) {
          const label = `L${i + 1} seed ${seed} 檢查點 ${cp}`;
          // 玩家寬 36，重生時以檢查點為中心
          const left = cp - 18;
          const right = cp + 18;
          const onGround = solidGroundSpans(lvl.platforms).some(
            ([start, end]) => start <= left && end >= right,
          );
          expect(onGround, `${label} 不在地面上`).toBe(true);
          // 從重生高度（HEIGHT-140）一路落到地面的通道必須淨空
          const column = { x: left, y: HEIGHT - 140, w: 36, h: 100 };
          const blocked = lvl.platforms.map(occupiedRect).some(
            (r) =>
              column.x < r.x + r.w &&
              column.x + column.w > r.x &&
              column.y < r.y + r.h &&
              column.y + column.h > r.y,
          );
          expect(blocked, `${label} 被平台擋住`).toBe(false);
        }
      });
    }
  });
});

describe("mushroom TUTORIAL_LEVEL（教學關）", () => {
  it("敵人都被限制在自己的區段，不會走過任何一道門", () => {
    const gates = TUTORIAL_LEVEL.gates ?? [];
    for (const e of TUTORIAL_LEVEL.enemies) {
      // 活動範圍：明確的巡邏邊界，或腳下的浮台（邊緣會折返）
      const perch = TUTORIAL_LEVEL.platforms.find(
        (p) =>
          p.y + p.h < HEIGHT - 0.5 &&
          Math.abs(p.y - (e.y + e.h)) <= 2 &&
          e.x >= p.x &&
          e.x + e.w <= p.x + p.w,
      );
      const range = e.patrol
        ? [e.patrol.minX, e.patrol.maxX]
        : perch
          ? [perch.x, perch.x + perch.w]
          : null;
      expect(range, `敵人 x=${e.x} 沒有活動範圍限制`).not.toBeNull();
      const [min, max] = range!;
      expect(e.x).toBeGreaterThanOrEqual(min);
      expect(e.x + e.w).toBeLessThanOrEqual(max);
      for (const gate of gates) {
        const crossesGate = min < gate.x + 24 && max > gate.x;
        expect(crossesGate, `敵人 x=${e.x} 會穿過門 ${gate.id}`).toBe(false);
        // 門的判定範圍 [gate.x-600, gate.x] 內外不可跨界
        const straddles =
          (min < gate.x - 600 && max > gate.x - 600) ||
          (min < gate.x && max > gate.x);
        expect(straddles, `敵人 x=${e.x} 跨進門 ${gate.id} 的判定範圍`).toBe(false);
      }
    }
  });


  it("標記為教學關且不進入 buildLevels 的結果", () => {
    expect(TUTORIAL_LEVEL.tutorial).toBe(true);
    const levels = withSeed(1, () => buildLevels(DEFAULTS));
    expect(levels).not.toContain(TUTORIAL_LEVEL);
    for (const lvl of levels) expect(lvl.tutorial).toBeUndefined();
  });

  it("地面完整無坑（教學關不會墜落死亡）", () => {
    const ground = groundPieces(TUTORIAL_LEVEL);
    expect(ground.some((p) => p.x <= 0 && p.x + p.w >= TUTORIAL_LEVEL.flag.x + 100)).toBe(
      true,
    );
  });

  it("踩蘑菇的門有對應的目標敵人在偵測範圍內", () => {
    for (const gate of TUTORIAL_LEVEL.gates ?? []) {
      if (gate.until !== "enemiesCleared") continue;
      const target = TUTORIAL_LEVEL.enemies.some(
        (e) => e.x >= gate.x - 600 && e.x <= gate.x,
      );
      expect(target, `門 ${gate.id} 缺目標敵人`).toBe(true);
    }
    expect(TUTORIAL_LEVEL.gates?.length).toBeGreaterThan(0);
  });

  it("告示依 x 排序且都在旗子前", () => {
    const triggers = TUTORIAL_LEVEL.triggers ?? [];
    expect(triggers.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < triggers.length; i++) {
      expect(triggers[i].x).toBeGreaterThan(triggers[i - 1].x);
    }
    for (const t of triggers) {
      expect(t.x + t.w).toBeLessThanOrEqual(TUTORIAL_LEVEL.flag.x + 100);
    }
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
