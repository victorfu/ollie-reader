export type GameState =
  | "menu"
  | "settings"
  | "playing"
  | "paused"
  | "win"
  | "dead"
  | "tutorialComplete";
export type Platform = {
  x: number;
  y: number;
  w: number;
  h: number;
  kind?: "solid" | "moving" | "spring"; // 未指定視為 solid
  move?: { axis: "x" | "y"; range: number; speed: number; phase?: number };
  // 執行期欄位（loadLevel 時記錄）
  baseX?: number;
  baseY?: number;
  squash?: number; // spring 擠壓動畫倒數
};
export type EnemyType = "normal" | "fast" | "jumper" | "spiked";
export type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
};
export type Enemy = {
  x: number;
  y: number;
  w: number;
  h: number;
  dir: 1 | -1;
  speed: number;
  alive: boolean;
  vy?: number;
  type: EnemyType;
  jumpTimer?: number;
  // 行為狀態
  baseSpeed?: number; // 原始速度
  isCharging?: boolean; // 是否正在衝刺
  chargeTimer?: number; // 衝刺/暫停計時器
  pauseTimer?: number; // spiked 暫停計時器
  // 巡邏邊界（世界座標）：碰到邊界就折返，用來把敵人留在自己的區段
  patrol?: { minX: number; maxX: number };
};
export type Coin = { x: number; y: number; r: number; taken: boolean };
export type Flag = { x: number; y: number; h: number };
export type PowerType = "star" | "feather" | "boot" | "heart";
export type Powerup = {
  x: number;
  y: number;
  r: number;
  type: PowerType;
  taken: boolean;
};
// 教學關：進入 [x, x+w] 區間時顯示 text 的告示（告示牌立在 anchorX 的地面上）
export type TutorialTrigger = {
  id: string;
  x: number;
  w: number;
  text: string;
  anchorX: number;
};
// 教學關：條件達成前擋路的門
export type TutorialGate = {
  id: string;
  x: number;
  hint: string;
  until: "enemiesCleared" | "coinsCollected";
};
export type AmbientKind =
  | "none"
  | "leaves"
  | "snow"
  | "fireflies"
  | "stars"
  | "sparkles";
export type LevelTheme = {
  id: string;
  name: string; // zh-TW 主題名（HUD 顯示）
  sky: { top: string; bottom: string };
  cloud: string;
  hillFar: string;
  hillNear: string;
  ground: string;
  platform: string;
  platformEdge: string;
  ambient: AmbientKind;
};
export type Level = {
  platforms: Platform[];
  enemies: Enemy[];
  coins: Coin[];
  powerups: Powerup[];
  flag: Flag;
  theme: LevelTheme;
  tutorial?: boolean; // 教學關：不扣生命、旗子改為完成教學
  triggers?: TutorialTrigger[];
  gates?: TutorialGate[];
  // 檢查點的 x（世界座標，立在實心地面上）；失去生命後從最後抵達的檢查點重生
  checkpoints?: number[];
};
export type MushroomProgress = {
  version: 1;
  highestUnlocked: number; // 0-based 已解鎖的最高關卡索引
  tutorialDone: boolean;
};
export type FloatingText = {
  x: number;
  y: number;
  text: string;
  life: number;
  color: string;
};
