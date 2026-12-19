import {
  OVEN_VENT_INTERVAL_MS,
  type CompiledLevel,
} from "../engine/simulation";
import type {
  BattleState,
  LevelSpec,
  SceneProp,
  SceneZone,
  ZoneKind,
} from "../types";
import { roundedRect } from "./shapes";

/**
 * 場景層：地板上的裝飾與地形區。
 *
 * 十二張地圖以前只有「米色地板 + 格線 + 一條棕色折線」，換的只有 theme 顏色，
 * 所以每張圖看起來都一樣。道具全部用 canvas 畫，不載圖檔——形狀簡單、
 * 縮放不糊，也不用等圖下載完才有畫面。
 */

/**
 * 不會動的裝飾：畫進靜態圖層，整場只畫一次。
 *
 * 會動的只有兩樣（氣球上下飄、櫻花的落瓣），那部分由 drawAnimatedProps 每幀
 * 另外畫。把兩者拆開，十幾個道具就不用每幀重畫一遍。
 */
export function drawStaticProps(
  ctx: CanvasRenderingContext2D,
  spec: LevelSpec,
): void {
  const props = spec.props;
  if (!props) return;

  for (let i = 0; i < props.length; i += 1) {
    const prop = props[i];
    if (prop.kind === "balloon") continue;
    ctx.save();
    ctx.translate(prop.x, prop.y);
    ctx.scale((prop.flip ? -1 : 1) * (prop.scale ?? 1), prop.scale ?? 1);
    PROP_PAINTERS[prop.kind](ctx, spec.theme.accent);
    ctx.restore();
  }
}

/** 會動的裝飾：氣球與櫻花落瓣。減少動態時停在固定的位置。 */
export function drawAnimatedProps(
  ctx: CanvasRenderingContext2D,
  spec: LevelSpec,
  timeMs: number,
  reducedMotion: boolean,
): void {
  const props = spec.props;
  if (!props) return;

  const clock = reducedMotion ? 0 : timeMs;
  for (let i = 0; i < props.length; i += 1) {
    const prop = props[i];
    if (prop.kind !== "balloon" && prop.kind !== "sakura") continue;
    ctx.save();
    ctx.translate(prop.x, prop.y);
    ctx.scale((prop.flip ? -1 : 1) * (prop.scale ?? 1), prop.scale ?? 1);
    if (prop.kind === "balloon") drawBalloon(ctx, clock, spec.theme.accent);
    else drawSakuraPetals(ctx, clock);
    ctx.restore();
  }
}

type ZonePainter = {
  /** 一句話描述長相與作用 */
  look: string;
  /** 不會動的底：畫進靜態圖層 */
  base: (ctx: CanvasRenderingContext2D, zone: SceneZone) => void;
  /** 每幀畫的部分：動畫與「現在有沒有在作用」 */
  live: (
    ctx: CanvasRenderingContext2D,
    zone: SceneZone,
    status: ZoneStatus,
  ) => void;
};

/** 地形區這一幀的狀態。重複使用同一個物件，不每幀配置。 */
export type ZoneStatus = {
  /** 動畫時間（毫秒）；減少動態時固定為 0 */
  clock: number;
  /** 這個地形區現在有沒有在作用（糖霜池：有塔站在裡面；烤箱口：波次進行中） */
  active: boolean;
  /** 烤箱口專用：距離下次噴火還有多久（毫秒） */
  msUntilFire: number;
};

/**
 * 以 ZoneKind 為鍵：新增一種地形區卻沒補畫法，TypeScript 會直接報錯，
 * 不會有地形區「有規則但畫面上看不到」。
 */
export const ZONE_ART: Record<ZoneKind, ZonePainter> = {
  sugarPool: {
    look: "潑在地上的一灘淡藍糖漿，中間一個「射程變遠」的徽章；有塔站進去時外圈亮起來",
    base: drawSugarPoolBase,
    live: drawSugarPoolLive,
  },
  ovenVent: {
    look: "橘紅色的焦痕圓圈 + 中間的出風格柵與火焰；外圈的弧是噴火倒數，最後一秒整圈亮起來",
    base: drawOvenVentBase,
    live: drawOvenVentLive,
  },
};

/** 地形區的底（靜態圖層用）。 */
export function drawZoneBases(
  ctx: CanvasRenderingContext2D,
  zones: SceneZone[],
): void {
  for (let i = 0; i < zones.length; i += 1) {
    const zone = zones[i];
    ctx.save();
    ctx.translate(zone.x, zone.y);
    ZONE_ART[zone.kind].base(ctx, zone);
    ctx.restore();
  }
}

const zoneStatus: ZoneStatus = { clock: 0, active: false, msUntilFire: 0 };

/**
 * 地形區每幀要畫的部分。
 *
 * `active` 的判定：糖霜池看有沒有塔站在圈內（加成有人在用）；烤箱口只在波次
 * 進行中才倒數噴火，準備階段是「睡著」的。
 */
export function drawZones(
  ctx: CanvasRenderingContext2D,
  level: CompiledLevel,
  state: BattleState,
  reducedMotion: boolean,
): void {
  const zones = level.spec.zones;
  if (!zones) return;

  for (let i = 0; i < zones.length; i += 1) {
    const zone = zones[i];
    zoneStatus.clock = reducedMotion ? 0 : state.timeMs;
    zoneStatus.msUntilFire = state.zoneTimers[i] ?? 0;
    zoneStatus.active =
      zone.kind === "ovenVent"
        ? state.phase === "wave"
        : hasTowerInside(zone, level, state);

    ctx.save();
    ctx.translate(zone.x, zone.y);
    ZONE_ART[zone.kind].live(ctx, zone, zoneStatus);
    ctx.restore();
  }
}

function hasTowerInside(
  zone: SceneZone,
  level: CompiledLevel,
  state: BattleState,
): boolean {
  for (let i = 0; i < state.towers.length; i += 1) {
    const slot = level.slotById.get(state.towers[i].slotId);
    if (!slot) continue;
    if (Math.hypot(slot.x - zone.x, slot.y - zone.y) <= zone.radius) return true;
  }
  return false;
}

const POOL_STEPS = 48;

/** 糖霜池的潑濺輪廓。幅度收在半徑 ±10% 內，跟判定用的正圓差不多大。 */
function tracePool(
  ctx: CanvasRenderingContext2D,
  zone: SceneZone,
  scale: number,
): void {
  // 座標當種子：每一灘的形狀不同，但同一灘永遠長一樣。
  const seed = poolSeed(zone);
  ctx.beginPath();
  for (let i = 0; i <= POOL_STEPS; i += 1) {
    const angle = (i / POOL_STEPS) * Math.PI * 2;
    const r =
      zone.radius *
      scale *
      (0.96 +
        0.04 * Math.sin(angle * 3 + seed) +
        0.03 * Math.sin(angle * 5 + seed * 2));
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function poolSeed(zone: SceneZone): number {
  return (zone.x * 13 + zone.y * 7) % (Math.PI * 2);
}

export const POOL_RIM_COLOR = "#5bb8e8";
export const POOL_ACTIVE_COLOR = "#ffffff";

/**
 * 糖霜池：潑在地上的一灘淡藍糖漿。站進去射程 +20%。
 *
 * 刻意不畫成「正圓 + 虛線」——那是空塔位、射程預覽的 UI 語彙，玩家會把它讀成
 * 操作提示而不是地形。潑濺形的實線邊緣 + 濺出去的小糖珠，一眼就是「地上有
 * 一灘東西」；整灘的大小就是加成的範圍。中間的徽章（往兩邊撐開的箭頭）說明
 * 它的作用是「射得更遠」。
 */
function drawSugarPoolBase(
  ctx: CanvasRenderingContext2D,
  zone: SceneZone,
): void {
  const seed = poolSeed(zone);

  ctx.fillStyle = "rgba(150, 214, 245, 0.68)";
  tracePool(ctx, zone, 1);
  ctx.fill();

  // 實線的厚邊。不用虛線——虛線在這個遊戲裡是 UI 的專用語彙。
  ctx.strokeStyle = POOL_RIM_COLOR;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // 內圈再疊一層淺色的小灘，糖漿才有「中間比較厚」的濃稠感。
  ctx.fillStyle = "rgba(214, 240, 252, 0.6)";
  ctx.save();
  ctx.translate(-zone.radius * 0.05, -zone.radius * 0.07);
  tracePool(ctx, zone, 0.72);
  ctx.fill();
  ctx.restore();

  // 濺出去的小糖珠；位置吃種子，每灘不同。
  ctx.fillStyle = "rgba(178, 227, 249, 0.8)";
  ctx.strokeStyle = "rgba(91, 184, 232, 0.6)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i += 1) {
    const angle = seed + 0.9 + i * 1.8;
    ctx.beginPath();
    ctx.arc(
      Math.cos(angle) * zone.radius * 1.16,
      Math.sin(angle) * zone.radius * 1.16,
      zone.radius * (0.07 - i * 0.012),
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.stroke();
  }

  // 糖面的左上反光。
  ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
  ctx.beginPath();
  ctx.ellipse(
    -zone.radius * 0.32,
    -zone.radius * 0.38,
    zone.radius * 0.3,
    zone.radius * 0.14,
    -0.5,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // 作用徽章：畫在下緣（中間通常站著塔），左右撐開的雙箭頭 =「射程變遠」。
  const badgeY = zone.radius * 0.62;
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = POOL_RIM_COLOR;
  ctx.lineWidth = 2;
  roundedRect(ctx, -19, badgeY - 9, 38, 18, 9);
  ctx.fill();
  ctx.stroke();

  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(-12, badgeY);
  ctx.lineTo(12, badgeY);
  ctx.moveTo(-7, badgeY - 4);
  ctx.lineTo(-12, badgeY);
  ctx.lineTo(-7, badgeY + 4);
  ctx.moveTo(7, badgeY - 4);
  ctx.lineTo(12, badgeY);
  ctx.lineTo(7, badgeY + 4);
  ctx.stroke();
}

function drawSugarPoolLive(
  ctx: CanvasRenderingContext2D,
  zone: SceneZone,
  status: ZoneStatus,
): void {
  // 有塔站進來：外圈多一道亮白的環，「加成正在生效」。
  if (status.active) {
    ctx.strokeStyle = POOL_ACTIVE_COLOR;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 3;
    tracePool(ctx, zone, 0.68);
    ctx.stroke();
  }

  // 糖粒：幾顆小菱形亮點輪流閃。全部畫進同一條路徑。
  const seed = poolSeed(zone);
  ctx.fillStyle = "#ffffff";
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const angle = seed + (i / 6) * Math.PI * 2;
    const distance = zone.radius * (0.25 + (0.4 * ((i * 5) % 7)) / 7);
    const twinkle = 0.5 + 0.5 * Math.sin(status.clock / 650 + i * 1.9);
    const size = 2 + twinkle * 1.8;
    const x = Math.cos(angle) * distance;
    const y = Math.sin(angle) * distance;
    ctx.moveTo(x, y - size);
    ctx.lineTo(x + size * 0.55, y);
    ctx.lineTo(x, y + size);
    ctx.lineTo(x - size * 0.55, y);
    ctx.closePath();
  }
  ctx.fill();
  ctx.globalAlpha = 1;
}

export const VENT_COLOR = "#d65c3c";
export const VENT_GLOW_COLOR = "#f58a6b";
/** 噴火前多久開始整圈亮起來（毫秒）。 */
const VENT_WARNING_MS = 1000;

/**
 * 烤箱口：每隔幾秒噴一次火，燒到圈內路面上的敵人。
 *
 * 底是一圈焦痕 + 實線外框（圈多大，火就燒多大）+ 中間的出風格柵。
 */
function drawOvenVentBase(
  ctx: CanvasRenderingContext2D,
  zone: SceneZone,
): void {
  ctx.fillStyle = "rgba(245, 138, 107, 0.14)";
  ctx.beginPath();
  ctx.arc(0, 0, zone.radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = VENT_COLOR;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // 出風格柵：一塊深色的圓角鐵板 + 三道縫。
  ctx.fillStyle = "#8a5a4a";
  roundedRect(ctx, -22, -17, 44, 34, 8);
  ctx.fill();

  ctx.strokeStyle = "#3d2620";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = -1; i <= 1; i += 1) {
    ctx.moveTo(-14, i * 9);
    ctx.lineTo(14, i * 9);
  }
  ctx.stroke();
}

/**
 * 烤箱口的即時狀態。
 *
 * - 睡著（準備階段）：只有底，沒有火、沒有倒數。
 * - 倒數中：外圈一道橘色的弧，從 12 點鐘方向順時針長出來，繞滿一圈就噴火；
 *   格柵上有一小撮火苗。
 * - 最後一秒：整圈亮起來、火苗變大——「等一下這裡會燒起來」，不是偷襲。
 */
function drawOvenVentLive(
  ctx: CanvasRenderingContext2D,
  zone: SceneZone,
  status: ZoneStatus,
): void {
  if (!status.active) return;

  const progress = Math.max(
    0,
    Math.min(1, 1 - status.msUntilFire / OVEN_VENT_INTERVAL_MS),
  );
  const warning = Math.max(0, 1 - status.msUntilFire / VENT_WARNING_MS);

  if (warning > 0) {
    ctx.fillStyle = VENT_GLOW_COLOR;
    ctx.globalAlpha = warning * 0.4;
    ctx.beginPath();
    ctx.arc(0, 0, zone.radius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = VENT_COLOR;
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 4 + warning * 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(
    0,
    0,
    zone.radius,
    -Math.PI / 2,
    -Math.PI / 2 + Math.PI * 2 * progress,
  );
  ctx.stroke();

  // 火苗：越接近噴火越大。
  const flame = 9 + warning * 9;
  ctx.fillStyle = VENT_GLOW_COLOR;
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.moveTo(0, -17 - flame * 1.5);
  ctx.quadraticCurveTo(flame, -17 - flame * 0.4, 0, -15);
  ctx.quadraticCurveTo(-flame, -17 - flame * 0.4, 0, -17 - flame * 1.5);
  ctx.fill();
}

type Painter = (ctx: CanvasRenderingContext2D, accent: string) => void;

const PROP_PAINTERS: Record<SceneProp["kind"], Painter> = {
  shopFront: (ctx, accent) => {
    ctx.fillStyle = "#fff6ec";
    ctx.strokeStyle = "#d8bfa4";
    ctx.lineWidth = 2;
    roundedRect(ctx, -70, -80, 140, 90, 10);
    ctx.fill();
    ctx.stroke();

    // 窗
    ctx.fillStyle = "#e8f2f6";
    roundedRect(ctx, -52, -62, 44, 40, 6);
    ctx.fill();
    ctx.stroke();
    roundedRect(ctx, 8, -62, 44, 40, 6);
    ctx.fill();
    ctx.stroke();

    // 門
    ctx.fillStyle = accent;
    roundedRect(ctx, -16, -14, 32, 24, 5);
    ctx.fill();
  },

  awning: (ctx, accent) => {
    // 條紋雨棚：一段一段畫，交替色
    for (let i = 0; i < 6; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? accent : "#fff6ec";
      ctx.beginPath();
      ctx.moveTo(-60 + i * 20, -14);
      ctx.lineTo(-40 + i * 20, -14);
      ctx.lineTo(-38 + i * 20, 12);
      ctx.lineTo(-58 + i * 20, 12);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(0,0,0,0.08)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-60, -14);
    ctx.lineTo(60, -14);
    ctx.stroke();
  },

  bench: (ctx) => {
    ctx.fillStyle = "#d7b48c";
    ctx.strokeStyle = "#b18f6a";
    ctx.lineWidth = 1.5;
    roundedRect(ctx, -34, -6, 68, 12, 5);
    ctx.fill();
    ctx.stroke();
    roundedRect(ctx, -34, -24, 68, 10, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#b18f6a";
    roundedRect(ctx, -28, 6, 6, 14, 2);
    ctx.fill();
    roundedRect(ctx, 22, 6, 6, 14, 2);
    ctx.fill();
  },

  planter: (ctx) => {
    ctx.fillStyle = "#c98f6b";
    roundedRect(ctx, -20, 0, 40, 22, 5);
    ctx.fill();
    ctx.fillStyle = "#7ac77a";
    for (const [dx, dy, r] of [
      [-9, -6, 11],
      [8, -8, 12],
      [0, -16, 10],
    ]) {
      ctx.beginPath();
      ctx.arc(dx, dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  },

  sakura: (ctx) => {
    ctx.fillStyle = "#a9744f";
    roundedRect(ctx, -5, -6, 10, 34, 3);
    ctx.fill();

    ctx.fillStyle = "#ffd0e0";
    ctx.beginPath();
    ctx.arc(-16, -18, 18, 0, Math.PI * 2);
    ctx.arc(15, -20, 17, 0, Math.PI * 2);
    ctx.arc(0, -34, 19, 0, Math.PI * 2);
    ctx.arc(-6, -10, 14, 0, Math.PI * 2);
    ctx.fill();
  },

  lamp: (ctx, accent) => {
    ctx.fillStyle = "#b8a58f";
    roundedRect(ctx, -3, -30, 6, 44, 3);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(0, -36, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.beginPath();
    ctx.arc(-3, -39, 4, 0, Math.PI * 2);
    ctx.fill();
  },

  cakeStand: (ctx, accent) => {
    ctx.fillStyle = "#f3e0cd";
    ctx.strokeStyle = "#cba985";
    ctx.lineWidth = 1.5;
    roundedRect(ctx, -26, -4, 52, 8, 4);
    ctx.fill();
    ctx.stroke();
    roundedRect(ctx, -5, 4, 10, 16, 3);
    ctx.fill();
    ctx.stroke();
    roundedRect(ctx, -18, 20, 36, 7, 3);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(-10, -10, 7, 0, Math.PI * 2);
    ctx.arc(6, -11, 8, 0, Math.PI * 2);
    ctx.fill();
  },

  // 氣球整顆都會動，由 drawAnimatedProps 畫；這裡留空只是為了讓對應表完整。
  balloon: () => {},
};

/** 上下浮動的氣球，讓靜態的場景有一點呼吸。 */
function drawBalloon(
  ctx: CanvasRenderingContext2D,
  clock: number,
  accent: string,
): void {
  const bob = Math.sin(clock / 1100) * 5;

  ctx.strokeStyle = "rgba(120,100,90,0.4)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, 26);
  ctx.quadraticCurveTo(4, 10 + bob, 0, -2 + bob);
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.ellipse(0, -16 + bob, 14, 17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  ctx.beginPath();
  ctx.ellipse(-5, -22 + bob, 4, 5.5, -0.4, 0, Math.PI * 2);
  ctx.fill();
}

/** 櫻花樹的落瓣：只吃時間，不進模擬狀態。 */
function drawSakuraPetals(ctx: CanvasRenderingContext2D, clock: number): void {
  ctx.fillStyle = "rgba(255, 175, 205, 0.85)";
  ctx.beginPath();
  for (let i = 0; i < 3; i += 1) {
    const phase = (clock / 2600 + i * 0.37) % 1;
    const x = -12 + i * 13 + Math.sin(phase * Math.PI * 4) * 7;
    const y = -6 + phase * 46;
    ctx.moveTo(x + 3.4, y);
    ctx.ellipse(x, y, 3.4, 2.2, phase * Math.PI * 2, 0, Math.PI * 2);
  }
  ctx.fill();
}
