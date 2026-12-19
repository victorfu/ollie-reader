import type { EnemyKind, LevelSpec, WaveGroup } from "../types";

function send(kind: EnemyKind, count: number, gapMs: number, delayMs = 0, pathIndex = 0): WaveGroup {
  return { kind, count, gapMs, delayMs, pathIndex };
}

// 機關中心用路程比例定位。指定波次取代通用編隊，保留通關獎金和 Boss 波。
// 多線的增援明確指定入口，不平均攤掉側翼的壓力。
type Plan = {
  at: number;
  radius: number;
  color: string;
  formations: Record<number, WaveGroup[]>;
};

export const CHAPTERS = {
  "kitchen-cross": {
    at: 0.23, radius: 135, color: "#bd402b",
    formations: {
      2: [send("gumdrop", 7, 550), send("marshmallow", 5, 470, 1700, 1), send("chocolate", 1, 0, 4500)],
      6: [send("soda", 5, 1050, 0, 1), send("gumdrop", 10, 560), send("marshmallow", 4, 320, 6200, 1)],
    },
  },
  "cookie-corridor": {
    at: 0.19, radius: 145, color: "#783d18",
    formations: {
      3: [send("chocolate", 4, 1650), send("gumdrop", 8, 620, 2200)],
      8: [send("chocolate", 7, 1430), send("soda", 6, 1050, 2600), send("marshmallow", 6, 320, 9400)],
    },
  },
  "parlour-hall": {
    at: 0.31, radius: 140, color: "#1869ad",
    formations: {
      4: [send("gumdrop", 8, 430), send("frosting-ghost", 5, 950, 1600, 1), send("marshmallow", 4, 390, 5300, 1)],
      6: [send("soda", 7, 720), send("gumdrop", 12, 420, 1900, 1), send("frosting-ghost", 3, 1150, 5800)],
    },
  },
  "stockroom-loop": {
    at: 0.29, radius: 130, color: "#995019",
    formations: {
      2: [send("soda", 7, 860), send("marshmallow", 6, 390, 3900), send("chocolate", 1, 0, 6400)],
      7: [send("chocolate", 3, 2500), send("soda", 11, 560, 1900), send("lollipop", 8, 600, 5600)],
    },
  },
  "jam-falls": {
    at: 0.22, radius: 155, color: "#bf165c",
    formations: {
      3: [send("chocolate", 4, 1900, 0, 1), send("soda", 7, 930), send("marshmallow", 5, 420, 3200, 1)],
      9: [send("marshmallow", 13, 350), send("frosting-ghost", 6, 890, 1200, 1), send("soda", 7, 650, 6100, 1)],
    },
  },
  "candy-factory": {
    at: 0.18, radius: 115, color: "#007c76",
    formations: {
      2: [send("chocolate", 2, 3500, 0, 2), send("gumdrop", 8, 530), send("marshmallow", 7, 380, 3000, 1)],
      6: [send("soda", 7, 800), send("gumdrop", 11, 480, 2000, 1), send("lollipop", 6, 780, 4400, 2)],
    },
  },
  "chocolate-fountain": {
    at: 0.27, radius: 145, color: "#8c3040",
    formations: {
      4: [send("lollipop", 7, 620), send("soda", 5, 760, 1800), send("marshmallow", 6, 290, 5300)],
      8: [send("chocolate", 6, 1650), send("lollipop", 6, 1020, 1900), send("gumdrop", 16, 420, 4400)],
    },
  },
  "honey-swirl": {
    at: 0.36, radius: 170, color: "#b15c04",
    formations: {
      3: [send("chocolate", 5, 1850), send("gumdrop", 10, 460, 1500), send("marshmallow", 6, 400, 6700)],
      7: [send("soda", 10, 680), send("frosting-ghost", 6, 1070, 1900), send("lollipop", 6, 800, 6200)],
    },
  },
  "marshmallow-stairs": {
    at: 0.24, radius: 150, color: "#4150be",
    formations: {
      4: [send("marshmallow", 9, 400, 0, 1), send("frosting-ghost", 7, 810), send("gumdrop", 6, 450, 4800)],
      9: [send("lollipop", 9, 590), send("frosting-ghost", 9, 720, 2100, 1), send("marshmallow", 12, 340, 6500, 1)],
    },
  },
  "candy-cane-pass": {
    at: 0.26, radius: 145, color: "#bd2845",
    formations: {
      2: [send("lollipop", 2, 3300), send("gumdrop", 11, 540, 800), send("marshmallow", 8, 340, 5100)],
      6: [send("soda", 9, 830), send("gumdrop", 15, 390, 1300), send("lollipop", 6, 570, 5600)],
    },
  },
  "cake-hall": {
    at: 0.2, radius: 120, color: "#8a2c94",
    formations: {
      3: [send("chocolate", 3, 1820), send("lollipop", 3, 1350, 0, 3), send("soda", 5, 1150, 1800, 1), send("gumdrop", 7, 620, 3200, 2)],
      7: [send("lollipop", 6, 720), send("marshmallow", 12, 430, 3200, 2), send("soda", 8, 850, 650, 3), send("chocolate", 4, 1600, 1100, 1)],
    },
  },
} satisfies Record<string, Plan>;

export type Chapter = keyof typeof CHAPTERS;

export function prepareChapter(level: LevelSpec): LevelSpec {
  if (!Object.hasOwn(CHAPTERS, level.id)) return level;
  const chapter = level.id as Chapter;
  const plan: Plan = CHAPTERS[chapter];
  return {
    ...level,
    chapter,
    waves: level.waves.map((wave, index) => ({
      ...wave,
      groups: plan.formations[index + 1] ?? wave.groups,
    })),
  };
}
