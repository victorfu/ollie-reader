import type { EnemyKind, EnemySpec, LiveEnemy } from "../types";
import { DOT_COLOR } from "../data/traits";
import { roundedRect } from "./shapes";

/**
 * 糖果怪的造型。
 *
 * 每一種怪有自己的輪廓——小孩不用看字，光看形狀就分得出誰是誰：圓頂的軟糖、
 * 戴面罩的棉花糖、方塊巧克力、冒泡的汽水、擠花形的幽靈、帶棍子的棒棒糖，
 * 還有三隻各自戴著皇冠 / 頭冠 / 蠟燭的 Boss。
 *
 * 畫法對應表以 EnemyKind 為鍵（`Record<EnemyKind, …>`），新增一種怪卻沒補畫法
 * 的話 TypeScript 會直接報錯，不會有怪以「退路圓球」的樣子上線。
 *
 * 效能：一波可以有幾十隻怪，在 iPad 上每隻都要便宜。所以這裡全部用單色填滿，
 * 不建立漸層、不用 shadowBlur，姿勢也寫進同一個重複使用的物件而不是每幀 new。
 */

type Palette = EnemySpec["palette"];

/** 一隻怪這一幀的姿勢。全部由時間推導，不佔模擬狀態。 */
export type EnemyPose = {
  /** 垂直位移（px）。走路是兩格跳動，飛行是平滑漂浮 */
  bob: number;
  /** 走路的兩格動畫：0 = 站穩、1 = 抬腳 */
  frame: 0 | 1;
  /** 抬腳那一格稍微拉長一點，落地那一格回復 */
  squash: number;
  /** 會轉的零件（棒棒糖的螺旋）轉到哪裡（弧度） */
  spin: number;
  /** 0–1 的呼吸值，Boss 光環用 */
  pulse: number;
  /** 狀態特效（星星、毒滴）的時間軸（毫秒） */
  clock: number;
};

const WALK_FRAME_MS = 240;

/**
 * 算出這一幀的姿勢，寫進 `out` 再回傳它（不配置新物件）。
 *
 * 減少動態時固定回傳靜止姿勢：沒有任何一個欄位跟時間有關。
 */
export function computeEnemyPose(
  out: EnemyPose,
  spec: EnemySpec,
  uid: number,
  timeMs: number,
  stunned: boolean,
  reducedMotion: boolean,
): EnemyPose {
  out.bob = 0;
  out.frame = 0;
  out.squash = 0;
  out.spin = 0;
  out.pulse = 0.5;
  out.clock = 0;
  if (reducedMotion) return out;

  out.clock = timeMs;
  out.pulse = 0.5 + 0.5 * Math.sin(timeMs / 420);
  // 暈眩：定在原地，只有頭上的星星在轉。
  if (stunned) return out;

  out.spin = timeMs / 520;

  if (spec.flying) {
    out.bob = Math.sin(timeMs / 380 + uid * 0.7) * spec.radius * 0.14;
    return out;
  }

  // uid 錯開步伐，一整排怪才不會像閱兵一樣同時抬腳。
  const step = Math.floor(timeMs / WALK_FRAME_MS + uid * 0.37) % 2;
  if (step === 1) {
    out.frame = 1;
    out.bob = -spec.radius * 0.08;
    out.squash = 0.04;
  }
  return out;
}

type Painter = (
  ctx: CanvasRenderingContext2D,
  r: number,
  palette: Palette,
  pose: EnemyPose,
) => void;

type EnemyArt = {
  /** 一句話描述長相，給人看的（也方便之後請人畫正式圖時對照） */
  look: string;
  paint: Painter;
};

const EYE = "#3b2f37";
const WHITE = "#ffffff";
const BLUSH = "rgba(255,140,170,0.5)";
const GOLD = "#ffd34d";

export const SHIELD_COLOR = "#8fc8ff";
export const STUN_STAR_COLOR = "#ffd84a";
const FROST_COLOR = "#9fdcff";
const HP_TRACK = "rgba(40,28,36,0.55)";

function outline(ctx: CanvasRenderingContext2D, r: number, shade: string): void {
  ctx.strokeStyle = shade;
  ctx.lineWidth = Math.max(1.5, r * 0.1);
  ctx.lineJoin = "round";
}

type Mood = "happy" | "grumpy" | "sly";

/** 兩顆黑眼睛 + 反光 + 嘴。每個部位各用一次 fill / stroke，兩眼合在同一條路徑裡。 */
function face(
  ctx: CanvasRenderingContext2D,
  r: number,
  y: number,
  mood: Mood = "happy",
  spread = 0.34,
): void {
  const dx = r * spread;
  const eye = Math.max(1.6, r * 0.13);

  ctx.fillStyle = EYE;
  ctx.beginPath();
  ctx.arc(-dx, y, eye, 0, Math.PI * 2);
  ctx.moveTo(dx + eye, y);
  ctx.arc(dx, y, eye, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = WHITE;
  ctx.beginPath();
  ctx.arc(-dx - eye * 0.3, y - eye * 0.35, eye * 0.38, 0, Math.PI * 2);
  ctx.moveTo(dx, y - eye * 0.35);
  ctx.arc(dx - eye * 0.3, y - eye * 0.35, eye * 0.38, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = BLUSH;
  ctx.beginPath();
  ctx.arc(-dx * 1.75, y + eye * 1.5, eye * 0.6, 0, Math.PI * 2);
  ctx.moveTo(dx * 1.75 + eye * 0.6, y + eye * 1.5);
  ctx.arc(dx * 1.75, y + eye * 1.5, eye * 0.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = EYE;
  ctx.lineWidth = Math.max(1.2, r * 0.07);
  ctx.lineCap = "round";
  ctx.beginPath();
  if (mood === "happy") {
    ctx.arc(0, y + eye * 0.9, eye * 0.9, Math.PI * 0.15, Math.PI * 0.85);
  } else if (mood === "sly") {
    ctx.moveTo(-eye * 0.9, y + eye * 1.5);
    ctx.quadraticCurveTo(eye * 0.2, y + eye * 2.1, eye * 1.1, y + eye * 1.1);
  } else {
    // 生氣：倒過來的嘴，加兩道往中間壓的眉毛。
    ctx.arc(0, y + eye * 2.3, eye * 0.9, Math.PI * 1.15, Math.PI * 1.85);
    ctx.moveTo(-dx - eye * 1.3, y - eye * 1.9);
    ctx.lineTo(-dx + eye * 0.9, y - eye * 1.1);
    ctx.moveTo(dx + eye * 1.3, y - eye * 1.9);
    ctx.lineTo(dx - eye * 0.9, y - eye * 1.1);
  }
  ctx.stroke();
}

/** 兩隻小腳；抬腳那一格左右腳一高一低。 */
function feet(
  ctx: CanvasRenderingContext2D,
  r: number,
  y: number,
  spread: number,
  color: string,
  pose: EnemyPose,
): void {
  const lift = pose.frame === 1 ? r * 0.12 : 0;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(-r * spread, y - lift, r * 0.2, 0, Math.PI * 2);
  ctx.moveTo(r * spread + r * 0.2, y);
  ctx.arc(r * spread, y, r * 0.2, 0, Math.PI * 2);
  ctx.fill();
}

/** 三個尖的皇冠，中間一顆寶石。底邊中心在 (0, y)。 */
function crown(
  ctx: CanvasRenderingContext2D,
  r: number,
  y: number,
  gem: string,
): void {
  const w = r * 0.5;
  const h = r * 0.42;
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.moveTo(-w, y);
  ctx.lineTo(-w * 1.1, y - h);
  ctx.lineTo(-w * 0.5, y - h * 0.5);
  ctx.lineTo(0, y - h * 1.2);
  ctx.lineTo(w * 0.5, y - h * 0.5);
  ctx.lineTo(w * 1.1, y - h);
  ctx.lineTo(w, y);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = gem;
  ctx.beginPath();
  ctx.arc(0, y - h * 0.3, r * 0.08, 0, Math.PI * 2);
  ctx.fill();
}

const paintGumdrop: Painter = (ctx, r, { body, shade, accent }, pose) => {
  feet(ctx, r, r * 0.86, 0.45, shade, pose);

  ctx.fillStyle = body;
  outline(ctx, r, shade);
  ctx.beginPath();
  ctx.moveTo(-r, r * 0.8);
  ctx.quadraticCurveTo(-r * 0.98, -r * 0.4, 0, -r * 0.92);
  ctx.quadraticCurveTo(r * 0.98, -r * 0.4, r, r * 0.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 表面的糖粒
  ctx.fillStyle = accent;
  ctx.beginPath();
  for (let i = 0; i < 4; i += 1) {
    const x = (i - 1.5) * r * 0.36;
    const y = -r * 0.48 + (i % 2) * r * 0.14;
    ctx.moveTo(x + r * 0.07, y);
    ctx.arc(x, y, r * 0.07, 0, Math.PI * 2);
  }
  ctx.fill();

  // 頭頂的小葉芽
  ctx.fillStyle = "#5fae4a";
  ctx.beginPath();
  ctx.ellipse(r * 0.18, -r * 1.05, r * 0.26, r * 0.12, -0.6, 0, Math.PI * 2);
  ctx.fill();

  face(ctx, r, r * 0.12);
};

const paintMarshmallow: Painter = (ctx, r, { body, shade, accent }, pose) => {
  // 身後的速度線：這隻跑得最快。
  ctx.strokeStyle = shade;
  ctx.lineWidth = Math.max(1.2, r * 0.09);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-r * 1.55, -r * 0.3);
  ctx.lineTo(-r * 1.15, -r * 0.3);
  ctx.moveTo(-r * 1.7, r * 0.15);
  ctx.lineTo(-r * 1.15, r * 0.15);
  ctx.stroke();

  feet(ctx, r, r * 0.8, 0.5, shade, pose);

  ctx.fillStyle = body;
  outline(ctx, r, shade);
  roundedRect(ctx, -r, -r * 0.78, r * 2, r * 1.56, r * 0.55);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.ellipse(-r * 0.35, -r * 0.55, r * 0.4, r * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();

  // 小偷面罩：橫過眼睛的一條深色帶子。
  ctx.fillStyle = "#6b5a7e";
  roundedRect(ctx, -r * 0.92, -r * 0.36, r * 1.84, r * 0.52, r * 0.2);
  ctx.fill();

  ctx.fillStyle = WHITE;
  ctx.beginPath();
  ctx.arc(-r * 0.38, -r * 0.1, r * 0.19, 0, Math.PI * 2);
  ctx.moveTo(r * 0.57, -r * 0.1);
  ctx.arc(r * 0.38, -r * 0.1, r * 0.19, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = EYE;
  ctx.beginPath();
  ctx.arc(-r * 0.33, -r * 0.08, r * 0.1, 0, Math.PI * 2);
  ctx.moveTo(r * 0.53, -r * 0.08);
  ctx.arc(r * 0.43, -r * 0.08, r * 0.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = EYE;
  ctx.lineWidth = Math.max(1.2, r * 0.07);
  ctx.beginPath();
  ctx.moveTo(-r * 0.18, r * 0.38);
  ctx.quadraticCurveTo(r * 0.1, r * 0.52, r * 0.3, r * 0.3);
  ctx.stroke();
};

const paintChocolate: Painter = (ctx, r, { body, shade, accent }, pose) => {
  feet(ctx, r, r * 0.92, 0.5, shade, pose);

  // 兩顆拳頭，方塊加上手才像「壯漢」。
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.arc(-r * 1.02, r * 0.2, r * 0.26, 0, Math.PI * 2);
  ctx.moveTo(r * 1.28, r * 0.2);
  ctx.arc(r * 1.02, r * 0.2, r * 0.26, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = body;
  outline(ctx, r, shade);
  roundedRect(ctx, -r * 0.9, -r * 0.92, r * 1.8, r * 1.8, r * 0.2);
  ctx.fill();
  ctx.stroke();

  // 巧克力磚的分割溝
  ctx.lineWidth = Math.max(1, r * 0.07);
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.92);
  ctx.lineTo(0, -r * 0.5);
  ctx.moveTo(0, r * 0.45);
  ctx.lineTo(0, r * 0.88);
  ctx.moveTo(-r * 0.9, r * 0.45);
  ctx.lineTo(r * 0.9, r * 0.45);
  ctx.stroke();

  // 左上角的反光
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(-r * 0.72, -r * 0.5);
  ctx.lineTo(-r * 0.72, -r * 0.74);
  ctx.lineTo(-r * 0.4, -r * 0.74);
  ctx.closePath();
  ctx.fill();

  face(ctx, r, -r * 0.08, "grumpy");
};

/** 汽水泡泡共用的本體：半透明的圓 + 高光。 */
function bubbleBody(
  ctx: CanvasRenderingContext2D,
  r: number,
  { body, shade, accent }: Palette,
): void {
  ctx.fillStyle = body;
  outline(ctx, r, shade);
  ctx.globalAlpha = 0.88;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.ellipse(-r * 0.4, -r * 0.48, r * 0.26, r * 0.14, -0.7, 0, Math.PI * 2);
  ctx.fill();
}

const paintSoda: Painter = (ctx, r, palette, pose) => {
  // 黏在頭上的兩顆小泡泡：打破之後就是它們掉下來（分裂成兩隻小汽水泡）。
  const wobble = pose.frame === 1 ? r * 0.05 : 0;
  ctx.fillStyle = palette.body;
  outline(ctx, r, palette.shade);
  ctx.beginPath();
  ctx.arc(-r * 0.62, -r * 0.88 - wobble, r * 0.36, 0, Math.PI * 2);
  ctx.moveTo(r * 1.0, -r * 0.82 + wobble);
  ctx.arc(r * 0.68, -r * 0.82 + wobble, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  bubbleBody(ctx, r, palette);

  // 往上冒的氣泡
  ctx.fillStyle = palette.accent;
  ctx.beginPath();
  ctx.arc(r * 0.45, r * 0.5, r * 0.08, 0, Math.PI * 2);
  ctx.moveTo(r * 0.32, r * 0.25);
  ctx.arc(r * 0.26, r * 0.25, r * 0.06, 0, Math.PI * 2);
  ctx.fill();

  face(ctx, r, r * 0.02);
};

const paintSodaMini: Painter = (ctx, r, palette) => {
  bubbleBody(ctx, r, palette);

  // 尾巴上的一滴，像剛被甩出來。
  ctx.fillStyle = palette.body;
  ctx.beginPath();
  ctx.moveTo(-r * 0.95, r * 0.45);
  ctx.lineTo(-r * 1.4, r * 0.85);
  ctx.lineTo(-r * 0.6, r * 0.8);
  ctx.closePath();
  ctx.fill();

  face(ctx, r, r * 0.05, "happy", 0.38);
};

const paintFrostingGhost: Painter = (ctx, r, { body, shade, accent }) => {
  // 擠花袋擠出來的一坨糖霜：頂端捲一個尖，下襬是波浪。
  ctx.fillStyle = body;
  outline(ctx, r, shade);
  ctx.beginPath();
  ctx.moveTo(-r * 0.92, r * 0.6);
  ctx.quadraticCurveTo(-r * 1.02, -r * 0.5, -r * 0.2, -r * 0.82);
  ctx.quadraticCurveTo(-r * 0.05, -r * 1.3, r * 0.42, -r * 1.22);
  ctx.quadraticCurveTo(r * 0.12, -r * 1.02, r * 0.3, -r * 0.74);
  ctx.quadraticCurveTo(r * 1.02, -r * 0.42, r * 0.92, r * 0.6);
  ctx.quadraticCurveTo(r * 0.69, r * 0.95, r * 0.46, r * 0.6);
  ctx.quadraticCurveTo(r * 0.23, r * 0.95, 0, r * 0.6);
  ctx.quadraticCurveTo(-r * 0.23, r * 0.95, -r * 0.46, r * 0.6);
  ctx.quadraticCurveTo(-r * 0.69, r * 0.95, -r * 0.92, r * 0.6);
  ctx.closePath();
  ctx.globalAlpha = 0.94;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.stroke();

  // 擠花的紋路
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(1.2, r * 0.09);
  ctx.beginPath();
  ctx.moveTo(-r * 0.62, -r * 0.42);
  ctx.quadraticCurveTo(0, -r * 0.7, r * 0.6, -r * 0.44);
  ctx.stroke();

  // 兩片小翅膀：會飛的就是這一隻。
  ctx.fillStyle = accent;
  ctx.strokeStyle = shade;
  ctx.lineWidth = Math.max(1, r * 0.06);
  ctx.beginPath();
  ctx.ellipse(-r * 1.08, -r * 0.05, r * 0.3, r * 0.16, 0.5, 0, Math.PI * 2);
  ctx.moveTo(r * 1.36, -r * 0.05);
  ctx.ellipse(r * 1.08, -r * 0.05, r * 0.3, r * 0.16, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  face(ctx, r, -r * 0.08);
};

const paintLollipop: Painter = (ctx, r, { body, shade, accent }, pose) => {
  // 棍子：從糖球底下伸出來，輪廓跟其他圓形的怪完全不同。
  ctx.fillStyle = "#fffaf0";
  ctx.strokeStyle = "#d9c7b0";
  ctx.lineWidth = Math.max(1, r * 0.06);
  roundedRect(ctx, -r * 0.1, r * 0.5, r * 0.2, r * 0.95, r * 0.1);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = body;
  outline(ctx, r, shade);
  ctx.beginPath();
  ctx.arc(0, -r * 0.18, r * 0.92, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 糖球上的螺旋。會轉——這隻不吃減速，一直在轉。
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(1.5, r * 0.15);
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i <= 14; i += 1) {
    const t = (i / 14) * Math.PI * 3;
    const reach = (i / 14) * r * 0.72;
    const x = Math.cos(t + pose.spin) * reach;
    const y = -r * 0.18 + Math.sin(t + pose.spin) * reach;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  face(ctx, r, -r * 0.2, "sly");
};

const paintPuddingKing: Painter = (ctx, r, { body, shade, accent }) => {
  // 盤子
  ctx.fillStyle = WHITE;
  ctx.strokeStyle = "#d9c7b0";
  ctx.lineWidth = Math.max(1, r * 0.05);
  ctx.beginPath();
  ctx.ellipse(0, r * 0.82, r * 1.2, r * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 布丁本體：上窄下寬
  ctx.fillStyle = body;
  outline(ctx, r, shade);
  ctx.beginPath();
  ctx.moveTo(-r, r * 0.8);
  ctx.quadraticCurveTo(-r * 0.92, -r * 0.45, -r * 0.6, -r * 0.78);
  ctx.lineTo(r * 0.6, -r * 0.78);
  ctx.quadraticCurveTo(r * 0.92, -r * 0.45, r, r * 0.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 往下流的焦糖
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.moveTo(-r * 0.62, -r * 0.8);
  ctx.lineTo(r * 0.62, -r * 0.8);
  ctx.quadraticCurveTo(r * 0.8, -r * 0.5, r * 0.62, -r * 0.3);
  ctx.quadraticCurveTo(r * 0.46, -r * 0.5, r * 0.3, -r * 0.52);
  ctx.quadraticCurveTo(r * 0.14, -r * 0.1, -r * 0.04, -r * 0.5);
  ctx.quadraticCurveTo(-r * 0.3, -r * 0.6, -r * 0.42, -r * 0.34);
  ctx.quadraticCurveTo(-r * 0.76, -r * 0.4, -r * 0.62, -r * 0.8);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.ellipse(-r * 0.25, -r * 0.7, r * 0.22, r * 0.05, 0, 0, Math.PI * 2);
  ctx.fill();

  crown(ctx, r, -r * 0.78, "#e2547a");
  face(ctx, r, r * 0.18, "grumpy", 0.36);
};

const paintMacaronQueen: Painter = (ctx, r, { body, shade, accent }) => {
  // 馬卡龍：兩片殼夾一層奶油，寬扁的三明治輪廓。
  ctx.fillStyle = body;
  outline(ctx, r, shade);
  ctx.beginPath();
  ctx.ellipse(0, r * 0.46, r * 1.05, r * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 奶油夾心的荷葉邊
  ctx.fillStyle = accent;
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const x = (i - 2.5) * r * 0.38;
    ctx.moveTo(x + r * 0.22, r * 0.12);
    ctx.arc(x, r * 0.12, r * 0.22, 0, Math.PI * 2);
  }
  ctx.fill();

  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(0, -r * 0.28, r * 1.05, r * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 上殼的反光
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.ellipse(-r * 0.42, -r * 0.56, r * 0.3, r * 0.08, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // 頭冠：一條弧 + 中間一顆愛心形的寶石
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = Math.max(2, r * 0.1);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(0, -r * 0.5, r * 0.55, Math.PI * 1.2, Math.PI * 1.8);
  ctx.stroke();

  ctx.fillStyle = "#ff6f9f";
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.98);
  ctx.lineTo(r * 0.17, -r * 1.2);
  ctx.lineTo(0, -r * 1.42);
  ctx.lineTo(-r * 0.17, -r * 1.2);
  ctx.closePath();
  ctx.fill();

  // 睫毛
  ctx.strokeStyle = EYE;
  ctx.lineWidth = Math.max(1.2, r * 0.05);
  ctx.beginPath();
  ctx.moveTo(-r * 0.5, -r * 0.3);
  ctx.lineTo(-r * 0.66, -r * 0.42);
  ctx.moveTo(r * 0.5, -r * 0.3);
  ctx.lineTo(r * 0.66, -r * 0.42);
  ctx.stroke();

  face(ctx, r, -r * 0.2, "happy", 0.36);
};

const paintCakeTitan: Painter = (ctx, r, { body, shade, accent }, pose) => {
  // 三層蛋糕，越上面越窄；每層上緣一條鮮奶油。
  outline(ctx, r, shade);
  for (let i = 0; i < 3; i += 1) {
    const w = r * (2 - i * 0.44);
    const y = r * (0.34 - i * 0.56);
    ctx.fillStyle = body;
    roundedRect(ctx, -w / 2, y, w, r * 0.58, r * 0.14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    roundedRect(ctx, -w / 2, y - r * 0.04, w, r * 0.17, r * 0.08);
    ctx.fill();
  }

  // 頂上的蠟燭；火焰跟著步伐左右晃。
  ctx.fillStyle = "#7fd4f5";
  roundedRect(ctx, -r * 0.07, -r * 1.2, r * 0.14, r * 0.42, r * 0.04);
  ctx.fill();

  ctx.fillStyle = "#ffb020";
  ctx.beginPath();
  ctx.ellipse(
    pose.frame === 1 ? r * 0.04 : -r * 0.02,
    -r * 1.34,
    r * 0.1,
    r * 0.17,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  face(ctx, r, -r * 0.02, "grumpy", 0.3);
};

export const ENEMY_ART: Record<EnemyKind, EnemyArt> = {
  gumdrop: {
    look: "綠色圓頂軟糖，表面撒糖粒，頭頂一片小葉芽，兩隻小腳，笑臉",
    paint: paintGumdrop,
  },
  marshmallow: {
    look: "粉白色軟方塊棉花糖，戴著橫過眼睛的小偷面罩，身後拖著速度線",
    paint: paintMarshmallow,
  },
  chocolate: {
    look: "深棕色方形巧克力磚，有分割溝與兩顆拳頭，皺眉生氣臉",
    paint: paintChocolate,
  },
  soda: {
    look: "半透明藍色大泡泡，頭上黏著兩顆小泡泡（打破會分裂），裡面冒氣泡",
    paint: paintSoda,
  },
  "soda-mini": {
    look: "淺藍色小泡泡，後面拖著一滴水尾巴，像剛被甩出來",
    paint: paintSodaMini,
  },
  "frosting-ghost": {
    look: "奶油色擠花糖霜幽靈，頂端捲一個尖、下襬波浪，兩片小翅膀，飄在影子上方",
    paint: paintFrostingGhost,
  },
  lollipop: {
    look: "粉紅色棒棒糖，圓糖球上有會轉的白色螺旋，底下伸出一根棍子，賊笑",
    paint: paintLollipop,
  },
  "pudding-king": {
    look: "盤子上的金黃布丁，頂端焦糖往下流，戴三尖金皇冠，Boss 金色光環",
    paint: paintPuddingKing,
  },
  "macaron-queen": {
    look: "紫色馬卡龍三明治（兩片殼夾奶油荷葉邊），金頭冠配粉紅寶石，長睫毛",
    paint: paintMacaronQueen,
  },
  "cake-titan": {
    look: "粉紅色三層大蛋糕，每層一條鮮奶油，頂上一根點著的藍蠟燭，生氣臉",
    paint: paintCakeTitan,
  },
};

/** 只畫怪的本體（不含狀態、血條）。原點在怪的中心。 */
export function drawEnemyArt(
  ctx: CanvasRenderingContext2D,
  kind: EnemyKind,
  radius: number,
  palette: Palette,
  pose: EnemyPose,
): void {
  ENEMY_ART[kind].paint(ctx, radius, palette, pose);
}

/** 護盾還剩幾成（0–1）。以這種怪「一次補滿的量」為滿。 */
export function shieldRatio(enemy: LiveEnemy, spec: EnemySpec): number {
  if (enemy.shieldHp <= 0) return 0;
  const full = spec.shield?.amount ?? enemy.escortShield ?? enemy.shieldHp;
  return Math.min(1, enemy.shieldHp / full);
}

/** 所有怪共用同一個姿勢物件：畫完一隻就覆寫，不必每隻每幀配置一個。 */
const scratchPose: EnemyPose = {
  bob: 0,
  frame: 0,
  squash: 0,
  spin: 0,
  pulse: 0.5,
  clock: 0,
};

/**
 * 畫一隻怪：影子 → Boss 光環 → 本體 → 狀態 → 血條。
 *
 * `sprite` 是之後換成正式圖檔時用的；有圖就畫圖，沒圖畫程式造型。
 */
export function drawEnemy(
  ctx: CanvasRenderingContext2D,
  enemy: LiveEnemy,
  spec: EnemySpec,
  timeMs: number,
  reducedMotion: boolean,
  sprite: CanvasImageSource | null = null,
  spriteWidth = 0,
  spriteHeight = 0,
  fromMouth = Infinity,
): void {
  const r = spec.radius;
  const stunned = enemy.stunMs > 0;
  const pose = computeEnemyPose(
    scratchPose,
    spec,
    enemy.uid,
    timeMs,
    stunned,
    reducedMotion,
  );

  ctx.save();
  ctx.translate(enemy.x, enemy.y);
  // Fit the whole unit (including shadows and bars) through the opening.
  // Reach full size as it clears the stone lip, even for the large bosses.
  if (fromMouth < r) {
    const scale = Math.min(1, (9 + Math.max(0, fromMouth) * 0.85) / r);
    ctx.scale(scale, scale);
  } else if (sprite && (enemy.x < r * 1.4 || enemy.y < r * 1.5 + 21)) {
    const emergence = Math.min(enemy.x / (r * 1.4), enemy.y / (r * 1.5 + 21));
    if (emergence <= 0) {
      ctx.restore();
      return;
    }
    ctx.scale(emergence, emergence);
  }

  // 影子留在地上不跟著跳：飛行怪的影子離得遠，一看就知道牠在空中。
  ctx.fillStyle = spec.flying ? "rgba(0,0,0,0.14)" : "rgba(0,0,0,0.1)";
  ctx.beginPath();
  ctx.ellipse(
    0,
    spec.flying ? r * 1.7 : r * 0.95,
    spec.flying ? r * 0.6 : r * 0.8,
    r * 0.2,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  if (spec.boss) {
    ctx.globalAlpha = 0.45 + pose.pulse * 0.4;
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(
      0,
      r * 0.9,
      r * (1.25 + pose.pulse * 0.12),
      r * (0.36 + pose.pulse * 0.04),
      0,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  ctx.save();
  ctx.translate(0, pose.bob);
  ctx.scale(1 - pose.squash, 1 + pose.squash);
  if (sprite && spriteWidth > 0 && spriteHeight > 0) {
    const scale = (r * 2.1) / Math.max(spriteWidth, spriteHeight);
    ctx.drawImage(
      sprite,
      (-spriteWidth * scale) / 2,
      (-spriteHeight * scale) / 2,
      spriteWidth * scale,
      spriteHeight * scale,
    );
  } else {
    ENEMY_ART[enemy.kind].paint(ctx, r, spec.palette, pose);
  }
  ctx.restore();

  if (!stunned && enemy.slowMs > 0) drawFrost(ctx, r);

  // 受擊閃白。減少動態時不畫——速射塔打起來是一秒好幾次的白光閃爍。
  if (enemy.flashMs > 0 && !reducedMotion) {
    ctx.globalAlpha = Math.min(1, enemy.flashMs / 90) * 0.65;
    ctx.fillStyle = WHITE;
    ctx.beginPath();
    ctx.arc(0, pose.bob, r * 1.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  if (enemy.dotMs > 0) drawDot(ctx, r, enemy.dotColor, pose.clock);
  if (stunned) drawStunStars(ctx, r, pose.clock);
  if (enemy.shieldHp > 0) drawShield(ctx, r, shieldRatio(enemy, spec));

  drawBars(ctx, enemy, spec);
  ctx.restore();
}

/** 減速：整隻罩上一層冰藍色，腳邊結三顆冰晶。 */
function drawFrost(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.fillStyle = FROST_COLOR;
  ctx.globalAlpha = 0.38;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 0.95;
  ctx.beginPath();
  for (let i = -1; i <= 1; i += 1) {
    const x = i * r * 0.62;
    const y = r * (0.95 - Math.abs(i) * 0.12);
    const s = r * 0.2;
    ctx.moveTo(x, y - s);
    ctx.lineTo(x + s * 0.6, y);
    ctx.lineTo(x, y + s * 0.7);
    ctx.lineTo(x - s * 0.6, y);
    ctx.closePath();
  }
  ctx.fill();
  ctx.globalAlpha = 1;
}

/**
 * 持續傷害：毒是往下滴的水滴，灼燒是往上竄的火星。
 *
 * 兩種方向相反、形狀不同，不只靠顏色分——色弱的小孩也看得出差別。
 */
function drawDot(
  ctx: CanvasRenderingContext2D,
  r: number,
  color: string,
  clock: number,
): void {
  const scorch = color === DOT_COLOR.scorch;
  ctx.fillStyle = color;
  ctx.beginPath();

  for (let i = 0; i < 3; i += 1) {
    const phase = (clock / 640 + i / 3) % 1;
    const x = (i - 1) * r * 0.72;
    const s = Math.max(2, r * 0.15);

    if (scorch) {
      const y = -r * 0.5 - phase * r * 0.9;
      ctx.moveTo(x, y - s * 1.3);
      ctx.lineTo(x + s * 0.7, y);
      ctx.lineTo(x, y + s * 0.6);
      ctx.lineTo(x - s * 0.7, y);
      ctx.closePath();
    } else {
      const y = r * 0.3 + phase * r * 0.9;
      ctx.moveTo(x, y - s * 1.4);
      ctx.lineTo(x + s * 0.7, y);
      ctx.arc(x, y, s * 0.7, 0, Math.PI);
      ctx.closePath();
    }
  }

  ctx.fill();
}

/** 暈眩：三顆星星在頭上繞圈。減少動態時星星停在原位。 */
function drawStunStars(
  ctx: CanvasRenderingContext2D,
  r: number,
  clock: number,
): void {
  const s = Math.max(3, r * 0.22);
  ctx.fillStyle = STUN_STAR_COLOR;
  ctx.beginPath();

  for (let i = 0; i < 3; i += 1) {
    const angle = clock / 260 + (i * Math.PI * 2) / 3;
    const x = Math.cos(angle) * r * 0.85;
    const y = -r * 1.3 + Math.sin(angle) * r * 0.22;
    ctx.moveTo(x, y - s);
    ctx.lineTo(x + s * 0.32, y - s * 0.32);
    ctx.lineTo(x + s, y);
    ctx.lineTo(x + s * 0.32, y + s * 0.32);
    ctx.lineTo(x, y + s);
    ctx.lineTo(x - s * 0.32, y + s * 0.32);
    ctx.lineTo(x - s, y);
    ctx.lineTo(x - s * 0.32, y - s * 0.32);
    ctx.closePath();
  }

  ctx.fill();
}

/**
 * 護盾：一顆淡藍色的泡泡罩住整隻怪，外圈的亮弧從 12 點鐘方向順時針掃出去，
 * 掃多遠 = 護盾剩多少。被打的時候弧會一路縮短，縮完泡泡就破了。
 */
function drawShield(
  ctx: CanvasRenderingContext2D,
  r: number,
  ratio: number,
): void {
  const reach = r * 1.35;

  ctx.fillStyle = SHIELD_COLOR;
  ctx.globalAlpha = 0.16;
  ctx.beginPath();
  ctx.arc(0, 0, reach, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = SHIELD_COLOR;
  ctx.globalAlpha = 0.3;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.globalAlpha = 0.95;
  ctx.lineWidth = 3.5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(0, 0, reach, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/**
 * 血條。小兵滿血時不畫（一整排滿血的血條只是雜訊）；Boss 永遠畫，而且比較大。
 * 有護盾時血條上方多一條藍色的護盾條。
 */
function drawBars(
  ctx: CanvasRenderingContext2D,
  enemy: LiveEnemy,
  spec: EnemySpec,
): void {
  const boss = spec.boss === true;
  if (!boss && enemy.hp >= enemy.maxHp && enemy.shieldHp <= 0) return;

  const r = spec.radius;
  const width = boss ? r * 2.4 : Math.max(26, r * 2);
  const height = boss ? 7 : 5;
  const x = -width / 2;
  // Boss 頭上有皇冠 / 蠟燭，血條要讓開。
  const y = -r * (boss ? 1.5 : 1.15) - height - 7;
  const ratio = Math.max(0, Math.min(1, enemy.hp / enemy.maxHp));

  if (enemy.shieldHp > 0) {
    ctx.fillStyle = HP_TRACK;
    roundedRect(ctx, x - 1, y - 6, width + 2, 5, 2.5);
    ctx.fill();
    ctx.fillStyle = SHIELD_COLOR;
    roundedRect(ctx, x, y - 5, width * shieldRatio(enemy, spec), 3, 1.5);
    ctx.fill();
  }

  ctx.fillStyle = HP_TRACK;
  roundedRect(ctx, x - 1, y - 1, width + 2, height + 2, (height + 2) / 2);
  ctx.fill();

  ctx.fillStyle =
    ratio > 0.5 ? "#67c96a" : ratio > 0.25 ? "#f2b544" : "#ef5f6b";
  roundedRect(ctx, x, y, width * ratio, height, height / 2);
  ctx.fill();
}
