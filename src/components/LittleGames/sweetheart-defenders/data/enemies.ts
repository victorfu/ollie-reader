import type { EnemyKind, EnemySpec } from "../types";

/**
 * 偷糖果的怪物。
 *
 * speed 與 radius 都跟著 1280×720 的畫布放大過；路徑長度拉得比畫布更多，
 * 所以怪橫越地圖的時間仍然比改版前長。
 *
 * 圖片載入前或失敗時，render/enemyArt.ts 會用 palette 畫出備援造型。
 *
 * hp 是「普通難度、第 1 波」的基準值；難度倍率與波次成長在 waves.ts 疊上去。
 */
export const ENEMIES: Record<EnemyKind, EnemySpec> = {
  gumdrop: {
    id: "gumdrop",
    sprite: "/sweetheart/enemies/gumdrop.webp",
    nameZh: "軟糖小兵",
    element: "leaf",
    hp: 40,
    speed: 56,
    armor: 0,
    reward: 6,
    cakeSteal: 1,
    radius: 17,
    palette: { body: "#a8e06a", shade: "#83bf46", accent: "#f4ffe3" },
  },
  marshmallow: {
    id: "marshmallow",
    sprite: "/sweetheart/enemies/marshmallow.webp",
    nameZh: "棉花糖飛賊",
    element: "dream",
    hp: 26,
    speed: 109,
    armor: 0,
    reward: 6,
    cakeSteal: 1,
    radius: 16,
    palette: { body: "#ffd9e8", shade: "#f0b6cd", accent: "#fffafc" },
  },
  chocolate: {
    id: "chocolate",
    sprite: "/sweetheart/enemies/chocolate.webp",
    nameZh: "巧克力壯漢",
    element: "ember",
    hp: 150,
    speed: 40,
    armor: 0.35,
    reward: 16,
    cakeSteal: 2,
    radius: 24,
    palette: { body: "#8b5e3c", shade: "#65422a", accent: "#d8a679" },
  },
  soda: {
    id: "soda",
    sprite: "/sweetheart/enemies/soda.webp",
    nameZh: "汽水泡泡",
    element: "tide",
    hp: 60,
    speed: 66,
    armor: 0,
    reward: 10,
    cakeSteal: 1,
    radius: 20,
    palette: { body: "#7fd4f5", shade: "#4fb0d8", accent: "#e8fbff" },
    splitInto: { kind: "soda-mini", count: 2 },
  },
  "soda-mini": {
    id: "soda-mini",
    sprite: "/sweetheart/enemies/soda-mini.webp",
    nameZh: "小汽水泡",
    element: "tide",
    hp: 22,
    speed: 90,
    armor: 0,
    reward: 3,
    cakeSteal: 1,
    radius: 12,
    palette: { body: "#a9e5fa", shade: "#6cc3e6", accent: "#f2fdff" },
  },
  "frosting-ghost": {
    id: "frosting-ghost",
    sprite: "/sweetheart/enemies/frosting-ghost.webp",
    nameZh: "糖霜幽靈",
    element: "light",
    // 重砲打不到飛行怪之後從 55 降到 36：一波十幾隻、一隻偷一塊，原本的血量
    // 等於「沒帶狙擊就整波漏光」。
    hp: 36,
    speed: 77,
    armor: 0,
    reward: 10,
    cakeSteal: 1,
    radius: 19,
    palette: { body: "#fff4d6", shade: "#e6cf9f", accent: "#fffdf5" },
    flying: true,
  },
  lollipop: {
    id: "lollipop",
    sprite: "/sweetheart/enemies/lollipop.webp",
    nameZh: "棒棒糖旋風",
    element: "spark",
    hp: 95,
    speed: 73,
    armor: 0.15,
    reward: 11,
    cakeSteal: 1,
    radius: 20,
    palette: { body: "#ff9ec4", shade: "#e5719f", accent: "#fff0f6" },
    slowImmune: true,
  },
  "pudding-king": {
    id: "pudding-king",
    sprite: "/sweetheart/enemies/pudding-king.webp",
    nameZh: "布丁大王",
    element: "crystal",
    hp: 700,
    speed: 35,
    armor: 0.25,
    reward: 88,
    cakeSteal: 2,
    radius: 37,
    palette: { body: "#f7c873", shade: "#cf9333", accent: "#ffeec2" },
    boss: true,
    // 小兵的賞金有上限，見 SUMMON_BOUNTY_CAP_RATIO。
    // 這隻要走約 60 秒才到櫃檯，所以召喚間隔拉長——4.5 秒一次會在牠橫越地圖的
    // 途中丟出快 40 隻小兵，還在學怎麼蓋塔的玩家會直接被埋掉。
    summon: { kind: "gumdrop", count: 2, everyMs: 7000 },
  },
  "macaron-queen": {
    id: "macaron-queen",
    sprite: "/sweetheart/enemies/macaron-queen.webp",
    nameZh: "馬卡龍女王",
    element: "star",
    hp: 1500,
    speed: 40,
    armor: 0.2,
    reward: 128,
    cakeSteal: 2,
    radius: 37,
    palette: { body: "#c7a3f0", shade: "#9c72cf", accent: "#f0e4ff" },
    boss: true,
    shield: { amount: 320, everyMs: 6500 },
  },
  "cake-titan": {
    id: "cake-titan",
    sprite: "/sweetheart/enemies/cake-titan.webp",
    nameZh: "蛋糕巨人",
    element: "dream",
    hp: 2400,
    speed: 29,
    armor: 0.4,
    reward: 224,
    cakeSteal: 3,
    radius: 45,
    palette: { body: "#ffd3e2", shade: "#e29ab4", accent: "#fff8fb" },
    boss: true,
    // 每次 2 隻（原本 4 隻）。4 隻時這場仗只有兩種結局：巨人被秒掉、一塊不掉，
    // 或是殺得不夠快、棉花糖一路湧到櫃檯整場輸光。2 隻時殺得慢是「掉幾塊」。
    summon: { kind: "marshmallow", count: 2, everyMs: 5000 },
  },
};

/**
 * 一隻 Boss 召喚出來的小兵，加起來最多值牠自己賞金的幾倍。
 *
 * 沒有上限的話，把 Boss 拖慢（以前還能用催眠塔整個定住）讓牠一直生小兵，
 * 就是一台無限的糖霜提款機。2 倍是量出來的：十二關用預設班底正常打，結果跟
 * 不設上限完全一樣；1 倍會讓店門小徑少一截收入，少帶一隻爆裂就守不住。
 */
export const SUMMON_BOUNTY_CAP_RATIO = 2;

export function getEnemy(kind: EnemyKind): EnemySpec {
  return ENEMIES[kind];
}
