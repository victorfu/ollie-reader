import { prepareChapter } from "./chapters";
import { buildWaves } from "./waveBuilder";
import type { LevelSpec } from "../types";

/**
 * 十二張地圖。座標都是 1280×720 的邏輯座標，畫面再 letterbox 縮放上去。
 *
 * 路徑最後一點就是櫃檯：怪物走到那裡就會偷走蛋糕。塔位不在這裡寫死——
 * 關卡只說「我要幾個」，實際座標由 data/slotPlanner.ts 沿著路徑排出來，
 * 所以每個塔位天生就打得到路。手打座標的年代有一半的塔位是空砲位。
 *
 * 路線長度不必嚴格遞增，但 levels.test.ts 擋著兩件事：沒有一條路短於
 * 2400px，而且壓軸關不能是全部裡最短的。改版前最後一關 22 秒就被走完
 *（比第一關還短），難度曲線整個是亂的。
 *
 * waveBuilder 產生基本波表，chapters.ts 再換入各關的手工編隊和機關。
 *
 * hpScale 是難度曲線本身：三種難度的選單拿掉之後（小朋友一律選輕鬆，等於
 * 同一份內容平衡了三次卻只有一次被玩到），鬆緊全部由這個值承擔。
 *
 * 這十二個值是用 engine/testBot.ts 的機器人一關一關量出來的（每關 6 支預設
 * 隊伍 × 5 種擺放順序，絕招全開與完全不按各一輪），不是等差數列：
 *   1.05 · 1.15 · 1.2 · 1.3 · 1.55 · 1.4 · 1.6 · 1.6 · 1.7 · 1.9 · 1.72 · 1.9
 * 數字不單調是因為地圖本身不一樣難——雙入口又有飛行怪的第 4、6 關，同樣的
 * 血量比單線的第 5、7 關難守；第 11 關一條路要擋兩隻蛋糕巨人，比四條長路的
 * 壓軸關更吃緊。目標是「機器人量到的結果」大致一路變難：不按絕招時第一關
 * 一塊不掉，第 2–7 關每支隊伍都過得了（平均守住 9 塊上下），第 8–12 關平均
 * 守住 7–8 塊、30 場裡最多輸 6 場。engine/balance*.test.ts 鎖著這些結果。
 *
 * 十二張圖都重畫過了，levels.test.ts 對每一張用同一套幾何規則，沒有豁免
 * 清單。每張圖的路線形狀刻意不同（折返、斜切、分岔、交叉、內旋、外旋），
 * 不是同一條 S 形換顏色。
 *
 * 地形區（zones）從教學關開始慢慢加：
 * - 糖霜池（sugarPool）一律壓在某一個塔位上，那個塔位射程 +20%。挑的多半是
 *   「看起來普通、但射程一長就守得到第二段路」的位置，等於問玩家：這個
 *   好位置要給誰？
 * - 烤箱口（ovenVent）第四關才出現，每關只放一個小的（半徑 48）、直接壓在
 *   路面上。它每 6 秒噴一次、一次燒掉軟糖六成多的血，所以一個標準大小的
 *   火圈就佔全關總血量的 8% 上下——放兩個就會變成地圖自己在打。測試把
 *   「沒人減速時的期望佔比」壓在 10% 以內；把怪用糖漿拖在火圈裡可以多吃
 *   好幾次，那是玩家賺到的。
 *
 * 道具（props）只是佈景，擺在離路、離塔位、離地形區都夠遠的空地。
 */

/**
 * 地圖 1「店門小徑」——教學關。只有三種怪，先熟悉放塔、升級、元素克制。
 *
 * 三條橫向長廊來回折返，全長約 3850px（舊版 2570px）。最快的棉花糖飛賊
 * 從 24 秒變成 35 秒才走得到櫃檯，玩家看得到「擋下來了」的過程。
 *
 * 長廊間距是 280 / 250px，這個數字是調出來的：塔位站在兩條長廊中間時離
 * 各 88 與 162–192px，射程 156 的速射只打得到自己那條，射程 195 的重砲和
 * 338 的狙擊才吃得到來回兩趟。第一版把間距壓到 200px，結果每個塔位都能守
 * 兩條路，防守強度直接翻倍——挑戰難度連亂擺一通都打得過，敵人數量開到 2.8
 * 倍也殺不動。射程差異變得有意義，選角才有取捨。
 */
const SHOP_PATH: LevelSpec = {
  id: "shop-path",
  captainStart: { x: 860, y: 90 },
  nameZh: "店門小徑",
  paths: [
    [
      { x: -60, y: 90 },
      { x: 1150, y: 90 },
      { x: 1150, y: 370 },
      { x: 130, y: 370 },
      { x: 130, y: 620 },
      { x: 1150, y: 620 },
      { x: 1215, y: 620 },
    ],
  ],
  slotPlan: { count: 12 },
  // 甜點店的門口。道具擺在兩排塔位之間的空檔，填掉以前那一大片空地板，
  // 又不會壓到塔位——塔位是生成的，座標印出來對過（levels.test.ts 也擋著）。
  props: [
    { kind: "planter", x: 150, y: 250 },
    { kind: "sakura", x: 330, y: 258 },
    { kind: "awning", x: 580, y: 196 },
    { kind: "shopFront", x: 580, y: 272 },
    { kind: "bench", x: 660, y: 328 },
    { kind: "lamp", x: 960, y: 254 },
    { kind: "balloon", x: 990, y: 322 },
    { kind: "cakeStand", x: 210, y: 466 },
    { kind: "planter", x: 300, y: 500, scale: 0.9 },
    { kind: "sakura", x: 640, y: 502, scale: 0.85, flip: true },
    { kind: "bench", x: 900, y: 478 },
    { kind: "lamp", x: 1150, y: 478 },
  ],
  // 教學關只放一種地形區，而且是加成型的：站對地方有好處，站錯也不會被罰。
  // 位置壓在 s3（741,178）上，讓那個塔位變成「看得出來比較好」的位置。
  zones: [{ kind: "sugarPool", x: 741, y: 200, radius: 86 }],
  waves: buildWaves({
    swarm: ["gumdrop"],
    rush: ["marshmallow"],
    tank: ["chocolate"],
    bosses: ["pudding-king"],
    intensity: 1,
    pathCount: 1,
  }),
  hpScale: 1.05,
  startingFrosting: 425,
  theme: {
    floor: "#fdf1e3",
    floorEdge: "#f0dcc4",
    path: "#e6c9a8",
    pathEdge: "#cba985",
    accent: "#ff9ec4",
  },
  coinReward: { clear: 60, threeStars: 40 },
};

/**
 * 地圖 2「廚房十字」——兩條走道在開頭真的交叉一次，然後併成一條共用主幹。
 *
 * 兩條路各自繞完全程的話，光是路面就佔掉畫布三分之一，而且會擠到沒地方放塔。
 * 交叉留在入口段，剩下的長度走同一條路。
 */
const KITCHEN_CROSS: LevelSpec = {
  id: "kitchen-cross",
  captainStart: { x: 300, y: 360 },
  nameZh: "廚房十字",
  paths: [
    [
      { x: -60, y: 120 },
      { x: 300, y: 120 },
      { x: 300, y: 460 },
      { x: 460, y: 460 },
      { x: 460, y: 640 },
      { x: 700, y: 640 },
      { x: 700, y: 320 },
      { x: 940, y: 320 },
      { x: 940, y: 640 },
      { x: 1160, y: 640 },
      { x: 1160, y: 200 },
      { x: 1210, y: 200 },
    ],
    [
      { x: -60, y: 460 },
      { x: 180, y: 460 },
      { x: 180, y: 240 },
      { x: 460, y: 240 },
      { x: 460, y: 460 },
      { x: 460, y: 640 },
      { x: 700, y: 640 },
      { x: 700, y: 320 },
      { x: 940, y: 320 },
      { x: 940, y: 640 },
      { x: 1160, y: 640 },
      { x: 1160, y: 200 },
      { x: 1210, y: 200 },
    ],
  ],
  slotPlan: { count: 12 },
  props: [
    { kind: "planter", x: 60, y: 600 },
    { kind: "lamp", x: 440, y: 70 },
    { kind: "cakeStand", x: 880, y: 170 },
    { kind: "planter", x: 1090, y: 70 },
  ],
  zones: [
    { kind: "sugarPool", x: 548, y: 280, radius: 60 },
  ],
  waves: buildWaves({
    swarm: ["gumdrop", "soda"],
    rush: ["marshmallow"],
    tank: ["chocolate"],
    bosses: ["pudding-king", "macaron-queen"],
    intensity: 1.1,
    pathCount: 2,
  }),
  // 多一條路等於防線要拆成兩半，開場的錢得夠蓋兩邊，不然第一波就會漏。
  hpScale: 1.15,
  startingFrosting: 578,
  theme: {
    floor: "#eef4f7",
    floorEdge: "#d8e4ea",
    path: "#c9dbe4",
    pathEdge: "#a6c1cd",
    accent: "#5bb8e8",
  },
  coinReward: { clear: 70, threeStars: 45 },
};

/**
 * 地圖「冰淇淋長廊」——從上緣進來走一段折返長廊，然後分岔成上下兩條櫃檯
 * 通道，到櫃檯前才合流。
 *
 * 兩條路共用前六成（入口到 (150,340) 的岔口），所以前段的塔位兩路的怪都打
 * 得到；岔開之後上道（y=480）較短、下道（y=650）較長，兩道之間那一排塔位
 * （y≈562–577）同時貼著兩條。取捨是：把火力放在岔口前吃全部的怪，還是放在
 * 兩道之間守最後一段。飛行的糖霜幽靈不管岔路，從入口直線飛向櫃檯（950px）。
 *
 * 長廊間距 260px（y=80 / 340），跟店門小徑一樣：速射只守得到自己那條，
 * 重砲與狙擊才吃得到兩條。第一個烤箱口放在長廊的轉角 (1150,340)，所有走
 * 地面的怪都會經過，旁邊放糖漿就能多燒一輪。
 */
const PARLOUR_HALL: LevelSpec = {
  id: "parlour-hall",
  captainStart: { x: 960, y: 80 },
  nameZh: "冰淇淋長廊",
  paths: [
    [
      { x: 500, y: -60 },
      { x: 500, y: 80 },
      { x: 1150, y: 80 },
      { x: 1150, y: 340 },
      { x: 150, y: 340 },
      { x: 150, y: 480 },
      { x: 1150, y: 480 },
      { x: 1150, y: 565 },
      { x: 1215, y: 565 },
    ],
    [
      { x: 500, y: -60 },
      { x: 500, y: 80 },
      { x: 1150, y: 80 },
      { x: 1150, y: 340 },
      { x: 150, y: 340 },
      { x: 150, y: 650 },
      { x: 1150, y: 650 },
      { x: 1150, y: 565 },
      { x: 1215, y: 565 },
    ],
  ],
  slotPlan: { count: 14 },
  props: [
    { kind: "sakura", x: 60, y: 70 },
    { kind: "bench", x: 280, y: 140 },
    { kind: "cakeStand", x: 920, y: 180 },
  ],
  zones: [
    { kind: "ovenVent", x: 1150, y: 340, radius: 48 },
  ],
  waves: buildWaves({
    swarm: ["gumdrop", "soda"],
    rush: ["marshmallow", "frosting-ghost"],
    tank: ["chocolate"],
    bosses: ["macaron-queen", "pudding-king"],
    intensity: 1.3,
    pathCount: 2,
  }),
  hpScale: 1.3,
  startingFrosting: 527,
  theme: {
    floor: "#fdf0f5",
    floorEdge: "#f3dbe5",
    path: "#f0cbdb",
    pathEdge: "#d9a6bd",
    accent: "#ff6f9f",
  },
  coinReward: { clear: 80, threeStars: 50 },
};

/**
 * 地圖「倉庫迴圈」——沿中線長驅直入，從上方繞回來切過自己的來時路，再沿
 * 底邊走到櫃檯。開始出免疫減速的棒棒糖。
 *
 * 整張圖只有一個交叉點 (240,360)，怪會經過兩次：旁邊的 s2、s10 是這張圖
 * 最值錢的塔位（涵蓋長度是直路旁塔位的兩倍）。中線那條 960px 的直路是狙擊
 * 的主場。烤箱口放在上方迴圈的轉角 (900,110)；糖霜池壓在迴圈外側的 s5，
 * 那裡原本只打得到一小段，射程一長就搆得到底邊。
 */
const STOCKROOM_LOOP: LevelSpec = {
  id: "stockroom-loop",
  captainStart: { x: 540, y: 360 },
  nameZh: "倉庫迴圈",
  paths: [
    [
      { x: -60, y: 360 },
      { x: 900, y: 360 },
      { x: 900, y: 110 },
      { x: 240, y: 110 },
      { x: 240, y: 620 },
      { x: 1165, y: 620 },
      { x: 1165, y: 360 },
      { x: 1215, y: 360 },
    ],
  ],
  slotPlan: { count: 16 },
  props: [
    { kind: "planter", x: 1040, y: 70 },
    { kind: "lamp", x: 1220, y: 220 },
    { kind: "bench", x: 60, y: 530 },
    { kind: "planter", x: 550, y: 470 },
  ],
  zones: [
    { kind: "ovenVent", x: 900, y: 110, radius: 48 },
    { kind: "sugarPool", x: 988, y: 303, radius: 60 },
  ],
  waves: buildWaves({
    swarm: ["soda", "gumdrop"],
    rush: ["marshmallow", "lollipop"],
    tank: ["chocolate", "lollipop"],
    bosses: ["pudding-king", "macaron-queen"],
    intensity: 1.35,
    pathCount: 1,
  }),
  hpScale: 1.55,
  startingFrosting: 578,
  theme: {
    floor: "#f2f0e6",
    floorEdge: "#e0dcc9",
    path: "#d8cfae",
    pathEdge: "#b6ab84",
    accent: "#f7c948",
  },
  coinReward: { clear: 90, threeStars: 55 },
};

/** 地圖 5「糖果工廠」——三個入口各繞一段，到最後四分之一才匯流。 */
const CANDY_FACTORY: LevelSpec = {
  id: "candy-factory",
  captainStart: { x: 400, y: 240 },
  nameZh: "糖果工廠",
  paths: [
    [
      { x: -60, y: 100 },
      { x: 240, y: 100 },
      { x: 240, y: 240 },
      { x: 440, y: 240 },
      { x: 440, y: 620 },
      { x: 620, y: 620 },
      { x: 620, y: 120 },
      { x: 860, y: 120 },
      { x: 860, y: 620 },
      { x: 1100, y: 620 },
      { x: 1100, y: 120 },
      { x: 1210, y: 120 },
    ],
    [
      { x: -60, y: 380 },
      { x: 240, y: 380 },
      { x: 240, y: 240 },
      { x: 440, y: 240 },
      { x: 440, y: 620 },
      { x: 620, y: 620 },
      { x: 620, y: 120 },
      { x: 860, y: 120 },
      { x: 860, y: 620 },
      { x: 1100, y: 620 },
      { x: 1100, y: 120 },
      { x: 1210, y: 120 },
    ],
    [
      { x: -60, y: 660 },
      { x: 140, y: 660 },
      { x: 140, y: 300 },
      { x: 300, y: 300 },
      { x: 300, y: 620 },
      { x: 440, y: 620 },
      { x: 620, y: 620 },
      { x: 620, y: 120 },
      { x: 860, y: 120 },
      { x: 860, y: 620 },
      { x: 1100, y: 620 },
      { x: 1100, y: 120 },
      { x: 1210, y: 120 },
    ],
  ],
  slotPlan: { count: 18 },
  props: [
    { kind: "balloon", x: 470, y: 70 },
    { kind: "cakeStand", x: 740, y: 300 },
    { kind: "lamp", x: 1220, y: 360 },
    { kind: "planter", x: 60, y: 220 },
  ],
  zones: [
    { kind: "sugarPool", x: 52, y: 475, radius: 50 },
    { kind: "ovenVent", x: 620, y: 120, radius: 48 },
    { kind: "sugarPool", x: 948, y: 123, radius: 56 },
  ],
  waves: buildWaves({
    swarm: ["gumdrop", "soda"],
    rush: ["marshmallow", "frosting-ghost", "lollipop"],
    tank: ["chocolate", "lollipop"],
    bosses: ["pudding-king", "macaron-queen"],
    intensity: 1.5,
    pathCount: 3,
  }),
  // 三個入口，開場至少要能一條路擺兩座。
  hpScale: 1.6,
  startingFrosting: 731,
  theme: {
    floor: "#f6eefc",
    floorEdge: "#e5d9f0",
    path: "#dcc9ee",
    pathEdge: "#b79cd6",
    accent: "#c39cf0",
  },
  coinReward: { clear: 100, threeStars: 60 },
};

/**
 * 地圖「巧克力噴泉」——從右上角進來，順時針由外向內繞一圈半，櫃檯在圖的
 * 中央偏左（噴泉）。
 *
 * 外圈三條邊都是 500–1000px 的長直路，內圈離外圈 230–290px，所以外圈的
 * 塔位多半守不到內圈（狙擊例外）。櫃檯在中間代表飛行怪的捷徑很短（888px），
 * 這是這張圖刻意的壓力來源，所以波表裡沒有糖霜幽靈。
 *
 * 舊版外圈 y=140–540、內圈 y=300–420，圈與圈只隔 120–160px：每個塔位都
 * 同時貼著兩三段路，而且有三個塔位落在絕招列底下。現在最後一段直路上有
 * 一個烤箱口——櫃檯前的最後一道火。
 */
const CHOCOLATE_FOUNTAIN: LevelSpec = {
  id: "chocolate-fountain",
  captainStart: { x: 1180, y: 540 },
  nameZh: "巧克力噴泉",
  paths: [
    [
      { x: 1180, y: -60 },
      { x: 1180, y: 630 },
      { x: 130, y: 630 },
      { x: 130, y: 110 },
      { x: 940, y: 110 },
      { x: 940, y: 400 },
      { x: 420, y: 400 },
    ],
  ],
  slotPlan: { count: 18 },
  props: [
    { kind: "planter", x: 300, y: 420 },
    { kind: "planter", x: 670, y: 230 },
    { kind: "bench", x: 580, y: 510 },
  ],
  zones: [
    { kind: "sugarPool", x: 218, y: 322, radius: 60 },
    { kind: "sugarPool", x: 1028, y: 166, radius: 56 },
    { kind: "ovenVent", x: 620, y: 400, radius: 48 },
  ],
  waves: buildWaves({
    swarm: ["gumdrop", "soda"],
    rush: ["marshmallow", "lollipop"],
    tank: ["chocolate", "lollipop"],
    bosses: ["macaron-queen", "cake-titan"],
    intensity: 1.55,
    pathCount: 1,
  }),
  hpScale: 1.6,
  startingFrosting: 646,
  theme: {
    floor: "#f5ece4",
    floorEdge: "#e2d2c3",
    path: "#d3a87f",
    pathEdge: "#a2764f",
    accent: "#8b5e3c",
  },
  coinReward: { clear: 110, threeStars: 65 },
};

/** 地圖 7「棉花糖雲梯」——兩條路上下交叉換邊，一直互相穿過。 */
const MARSHMALLOW_STAIRS: LevelSpec = {
  id: "marshmallow-stairs",
  captainStart: { x: 390, y: 240 },
  nameZh: "棉花糖雲梯",
  paths: [
    [
      { x: -60, y: 110 },
      { x: 200, y: 110 },
      { x: 200, y: 360 },
      { x: 390, y: 360 },
      { x: 390, y: 80 },
      { x: 580, y: 80 },
      { x: 580, y: 640 },
      { x: 770, y: 640 },
      { x: 770, y: 80 },
      { x: 960, y: 80 },
      { x: 960, y: 640 },
      { x: 1150, y: 640 },
      { x: 1150, y: 330 },
      { x: 1210, y: 330 },
    ],
    [
      { x: -60, y: 610 },
      { x: 200, y: 610 },
      { x: 200, y: 360 },
      { x: 390, y: 360 },
      { x: 390, y: 80 },
      { x: 580, y: 80 },
      { x: 580, y: 640 },
      { x: 770, y: 640 },
      { x: 770, y: 80 },
      { x: 960, y: 80 },
      { x: 960, y: 640 },
      { x: 1150, y: 640 },
      { x: 1150, y: 330 },
      { x: 1210, y: 330 },
    ],
  ],
  slotPlan: { count: 19 },
  props: [
    { kind: "bench", x: 60, y: 320 },
    { kind: "planter", x: 340, y: 580 },
    { kind: "lamp", x: 1100, y: 70 },
    { kind: "balloon", x: 1060, y: 300 },
  ],
  zones: [
    { kind: "ovenVent", x: 200, y: 360, radius: 48 },
    { kind: "sugarPool", x: 668, y: 107, radius: 58 },
    { kind: "sugarPool", x: 1192, y: 242, radius: 58 },
  ],
  waves: buildWaves({
    swarm: ["soda", "gumdrop"],
    rush: ["marshmallow", "frosting-ghost", "lollipop"],
    tank: ["chocolate", "lollipop"],
    bosses: ["cake-titan", "macaron-queen"],
    intensity: 1.65,
    pathCount: 2,
  }),
  hpScale: 1.9,
  startingFrosting: 782,
  theme: {
    floor: "#fdf4f8",
    floorEdge: "#f0dde6",
    path: "#f6dbe6",
    pathEdge: "#dcaec2",
    accent: "#ff9ec4",
  },
  coinReward: { clear: 120, threeStars: 70 },
};

/**
 * 地圖 8「蛋糕大廳」——四個入口全開，最後併成一條很長的共用終段。
 *
 * 四個入口刻意只有很短的引道就匯流：讓四條路各自繞完全程的話，畫面會變成
 * 一團互相疊在一起、看不出哪條是哪條的義大利麵。現在是四條短引道 + 一條看
 * 得清楚的長路，開場仍然要同時顧四個方向。
 */
const CAKE_HALL: LevelSpec = {
  id: "cake-hall",
  captainStart: { x: 540, y: 120 },
  nameZh: "蛋糕大廳",
  paths: [
    [
      { x: -60, y: 80 },
      { x: 140, y: 80 },
      { x: 140, y: 350 },
      { x: 300, y: 350 },
      { x: 300, y: 120 },
      { x: 1100, y: 120 },
      { x: 1100, y: 280 },
      { x: 420, y: 280 },
      { x: 420, y: 440 },
      { x: 1100, y: 440 },
      { x: 1100, y: 600 },
      { x: 420, y: 600 },
      { x: 420, y: 690 },
      { x: 1210, y: 690 },
    ],
    [
      { x: -60, y: 260 },
      { x: 140, y: 260 },
      { x: 140, y: 350 },
      { x: 300, y: 350 },
      { x: 300, y: 120 },
      { x: 1100, y: 120 },
      { x: 1100, y: 280 },
      { x: 420, y: 280 },
      { x: 420, y: 440 },
      { x: 1100, y: 440 },
      { x: 1100, y: 600 },
      { x: 420, y: 600 },
      { x: 420, y: 690 },
      { x: 1210, y: 690 },
    ],
    [
      { x: -60, y: 440 },
      { x: 140, y: 440 },
      { x: 140, y: 350 },
      { x: 300, y: 350 },
      { x: 300, y: 120 },
      { x: 1100, y: 120 },
      { x: 1100, y: 280 },
      { x: 420, y: 280 },
      { x: 420, y: 440 },
      { x: 1100, y: 440 },
      { x: 1100, y: 600 },
      { x: 420, y: 600 },
      { x: 420, y: 690 },
      { x: 1210, y: 690 },
    ],
    [
      { x: -60, y: 620 },
      { x: 140, y: 620 },
      { x: 140, y: 350 },
      { x: 300, y: 350 },
      { x: 300, y: 120 },
      { x: 1100, y: 120 },
      { x: 1100, y: 280 },
      { x: 420, y: 280 },
      { x: 420, y: 440 },
      { x: 1100, y: 440 },
      { x: 1100, y: 600 },
      { x: 420, y: 600 },
      { x: 420, y: 690 },
      { x: 1210, y: 690 },
    ],
  ],
  slotPlan: { count: 19 },
  props: [
    { kind: "lamp", x: 1220, y: 70 },
    { kind: "planter", x: 260, y: 580 },
    { kind: "balloon", x: 1220, y: 300 },
  ],
  zones: [
    { kind: "ovenVent", x: 140, y: 170, radius: 48 },
    { kind: "ovenVent", x: 140, y: 530, radius: 48 },
    { kind: "sugarPool", x: 224, y: 80, radius: 56 },
    { kind: "sugarPool", x: 727, y: 528, radius: 58 },
  ],
  waves: buildWaves({
    swarm: ["gumdrop", "soda"],
    rush: ["marshmallow", "frosting-ghost", "lollipop"],
    tank: ["chocolate", "lollipop"],
    bosses: ["macaron-queen", "cake-titan"],
    intensity: 1.75,
    pathCount: 4,
  }),
  hpScale: 1.9,
  startingFrosting: 952,
  theme: {
    floor: "#fff6ea",
    floorEdge: "#f0e0cd",
    path: "#f5d7b8",
    pathEdge: "#d3ab84",
    accent: "#f7c948",
  },
  coinReward: { clear: 140, threeStars: 80 },
};

/**
 * 地圖「餅乾迴廊」——一個大 Z 字：上下兩條 1100px 的長直道，中間用一條
 * 斜切的對角線接起來。練習把火力集中在轉角。
 *
 * 兩個轉角都是銳角，角落內側的塔位（s4、s5、s10、s11）同時貼著兩段路，
 * 涵蓋長度是直路旁塔位的一倍半到兩倍；對角線中段與兩條直道的外端則只有狙擊搆得到
 * 第二段路。這是第一張有斜線的圖——前兩關全是直角，這裡開始塔位不再排成
 * 整齊的橫列。糖霜池壓在第一個轉角內側的 s5。
 *
 * 波表的雜兵順序跟廚房十字相反（汽水泡泡先出），不然這一關只是上一關的
 * 波表換張地圖再打一次。
 */
const COOKIE_CORRIDOR: LevelSpec = {
  id: "cookie-corridor",
  captainStart: { x: 760, y: 110 },
  nameZh: "餅乾迴廊",
  paths: [
    [
      { x: -60, y: 110 },
      { x: 1130, y: 110 },
      { x: 170, y: 610 },
      { x: 1215, y: 610 },
    ],
  ],
  slotPlan: { count: 13 },
  props: [
    { kind: "lamp", x: 60, y: 340 },
    { kind: "bench", x: 290, y: 340 },
    { kind: "cakeStand", x: 930, y: 420 },
    { kind: "balloon", x: 1150, y: 330 },
  ],
  zones: [
    { kind: "sugarPool", x: 1088, y: 198, radius: 58 },
  ],
  waves: buildWaves({
    swarm: ["soda", "gumdrop"],
    rush: ["marshmallow"],
    tank: ["chocolate"],
    bosses: ["pudding-king", "macaron-queen"],
    intensity: 1.2,
    pathCount: 1,
  }),
  hpScale: 1.2,
  startingFrosting: 500,
  theme: {
    floor: "#fbf0dd",
    floorEdge: "#eddcbc",
    path: "#dfc294",
    pathEdge: "#bfa06e",
    accent: "#d98f4e",
  },
  coinReward: { clear: 75, threeStars: 45 },
};

/**
 * 地圖「果醬瀑布」——兩個入口從上緣進來，匯流後往右一路直落的瀑布群。
 *
 * 兩個入口都放在畫面左半、櫃檯放右下：第一版把右邊的入口放在 (1120,-60)、
 * 櫃檯在 (1210,260)，糖霜幽靈直線飛過去只有 332px，四秒就偷到蛋糕，
 * 什麼塔都來不及反應。入口跟櫃檯的直線距離是飛行怪的實際路程，擺位時
 * 必須跟走地路線一起看。
 */
const JAM_FALLS: LevelSpec = {
  id: "jam-falls",
  captainStart: { x: 400, y: 300 },
  nameZh: "果醬瀑布",
  paths: [
    [
      { x: 160, y: -60 },
      { x: 160, y: 140 },
      { x: 400, y: 140 },
      { x: 400, y: 620 },
      { x: 600, y: 620 },
      { x: 600, y: 220 },
      { x: 800, y: 220 },
      { x: 800, y: 620 },
      { x: 1000, y: 620 },
      { x: 1000, y: 220 },
      { x: 1180, y: 220 },
      { x: 1180, y: 560 },
      { x: 1210, y: 560 },
    ],
    [
      { x: 640, y: -60 },
      { x: 640, y: 140 },
      { x: 400, y: 140 },
      { x: 400, y: 620 },
      { x: 600, y: 620 },
      { x: 600, y: 220 },
      { x: 800, y: 220 },
      { x: 800, y: 620 },
      { x: 1000, y: 620 },
      { x: 1000, y: 220 },
      { x: 1180, y: 220 },
      { x: 1180, y: 560 },
      { x: 1210, y: 560 },
    ],
  ],
  slotPlan: { count: 17 },
  props: [
    { kind: "sakura", x: 60, y: 300 },
    { kind: "planter", x: 60, y: 530 },
    { kind: "bench", x: 250, y: 660 },
    { kind: "lamp", x: 780, y: 70 },
  ],
  zones: [
    { kind: "ovenVent", x: 400, y: 620, radius: 48 },
    { kind: "sugarPool", x: 996, y: 133, radius: 60 },
  ],
  waves: buildWaves({
    swarm: ["soda", "gumdrop"],
    rush: ["marshmallow", "frosting-ghost"],
    tank: ["chocolate", "lollipop"],
    bosses: ["macaron-queen", "pudding-king"],
    intensity: 1.45,
    pathCount: 2,
  }),
  hpScale: 1.4,
  startingFrosting: 700,
  theme: {
    floor: "#fdeef2",
    floorEdge: "#f3d3dd",
    path: "#efb8c9",
    pathEdge: "#d18ba1",
    accent: "#e05c81",
  },
  coinReward: { clear: 95, threeStars: 60 },
};

/**
 * 地圖「蜂蜜漩渦」——先直衝到中心，在中間勾一個小圈，再繞著外圈走大半
 * 圈出去。外圈的轉角都切成斜邊，看起來是八角形的漩渦而不是方框。
 *
 * 直衝段會穿過外圈的左邊 (160,360)，那是唯一的交叉點；中心小圈裡的 s6
 * 三面都是路，是全圖涵蓋最長的塔位。舊版三圈之間只隔 120–160px，塔位
 * 排不下也分不出好壞（最差的只涵蓋 176px）。
 *
 * 烤箱口在中心小圈的第一個轉角 (640,250)；兩個糖霜池一個壓在交叉點旁的
 * s11（已經是咽喉點，再加射程——全圖最搶手的位置），一個壓在右側出口旁
 * 的 s17（給狙擊守最後一段）。
 */
const HONEY_SWIRL: LevelSpec = {
  id: "honey-swirl",
  captainStart: { x: 897, y: 327 },
  nameZh: "蜂蜜漩渦",
  paths: [
    [
      { x: -60, y: 360 },
      { x: 640, y: 360 },
      { x: 640, y: 250 },
      { x: 820, y: 250 },
      { x: 900, y: 330 },
      { x: 900, y: 390 },
      { x: 820, y: 470 },
      { x: 400, y: 470 },
      { x: 400, y: 630 },
      { x: 240, y: 630 },
      { x: 160, y: 550 },
      { x: 160, y: 170 },
      { x: 240, y: 90 },
      { x: 1040, y: 90 },
      { x: 1120, y: 170 },
      { x: 1120, y: 630 },
      { x: 1215, y: 630 },
    ],
  ],
  slotPlan: { count: 18 },
  props: [
    { kind: "sakura", x: 60, y: 70 },
    { kind: "planter", x: 60, y: 630 },
    { kind: "lamp", x: 1010, y: 290 },
    { kind: "bench", x: 880, y: 600 },
  ],
  zones: [
    { kind: "sugarPool", x: 248, y: 293, radius: 58 },
    { kind: "ovenVent", x: 640, y: 250, radius: 48 },
    { kind: "sugarPool", x: 1208, y: 384, radius: 60 },
  ],
  waves: buildWaves({
    swarm: ["soda", "gumdrop"],
    rush: ["frosting-ghost", "marshmallow", "lollipop"],
    tank: ["chocolate", "lollipop"],
    bosses: ["cake-titan", "macaron-queen"],
    intensity: 1.6,
    pathCount: 1,
  }),
  hpScale: 1.7,
  startingFrosting: 750,
  theme: {
    floor: "#fdf6e0",
    floorEdge: "#efe1b8",
    path: "#ecd28e",
    pathEdge: "#c9a95e",
    accent: "#d9a13a",
  },
  coinReward: { clear: 115, threeStars: 70 },
};

/** 地圖「拐杖糖山道」——由下往上四條長髮夾彎，一條路吃滿整張圖。 */
const CANDY_CANE_PASS: LevelSpec = {
  id: "candy-cane-pass",
  captainStart: { x: 540, y: 650 },
  nameZh: "拐杖糖山道",
  paths: [
    [
      { x: -60, y: 650 },
      { x: 1150, y: 650 },
      { x: 1150, y: 470 },
      { x: 130, y: 470 },
      { x: 130, y: 290 },
      { x: 1150, y: 290 },
      { x: 1150, y: 110 },
      { x: 1210, y: 110 },
    ],
  ],
  slotPlan: { count: 19 },
  props: [
    { kind: "sakura", x: 60, y: 70 },
    { kind: "lamp", x: 330, y: 70 },
    { kind: "planter", x: 560, y: 70 },
    { kind: "bench", x: 790, y: 70 },
    { kind: "lamp", x: 1020, y: 70 },
  ],
  zones: [
    { kind: "ovenVent", x: 130, y: 470, radius: 48 },
    { kind: "sugarPool", x: 615, y: 382, radius: 58 },
    { kind: "sugarPool", x: 1086, y: 202, radius: 58 },
  ],
  waves: buildWaves({
    swarm: ["gumdrop", "soda"],
    rush: ["marshmallow", "frosting-ghost", "lollipop"],
    tank: ["lollipop", "chocolate"],
    bosses: ["macaron-queen", "cake-titan"],
    intensity: 1.7,
    pathCount: 1,
  }),
  hpScale: 1.72,
  startingFrosting: 850,
  theme: {
    floor: "#fdf2f0",
    floorEdge: "#f2d8d4",
    path: "#eec3bd",
    pathEdge: "#d1948c",
    accent: "#e0555f",
  },
  coinReward: { clear: 130, threeStars: 75 },
};

export const LEVELS: LevelSpec[] = [
  SHOP_PATH,
  KITCHEN_CROSS,
  COOKIE_CORRIDOR,
  PARLOUR_HALL,
  STOCKROOM_LOOP,
  JAM_FALLS,
  CANDY_FACTORY,
  CHOCOLATE_FOUNTAIN,
  HONEY_SWIRL,
  MARSHMALLOW_STAIRS,
  CANDY_CANE_PASS,
  CAKE_HALL,
].map(prepareChapter);

export function getLevel(id: string): LevelSpec | undefined {
  return LEVELS.find((level) => level.id === id);
}
