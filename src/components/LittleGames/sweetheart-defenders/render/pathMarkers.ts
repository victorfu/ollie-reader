import { HEIGHT, PATH_WIDTH, WIDTH } from "../constants";
import { getEnemy } from "../data/enemies";
import type { CompiledPath } from "../engine/path";
import type { CompiledLevel } from "../engine/simulation";
import type { Vec2 } from "../types";

/**
 * 路線的標示：入口、行進方向、終點、飛行航線。
 *
 * 每條路都從畫布外面（x = -60）開始，所以「起點」本身是看不到的。玩家要知道
 * 的是「怪會從畫面的哪個邊冒出來、往哪邊走」，所以這裡先算出路線真正進入
 * 畫布的那一點，入口的門與方向箭頭都以它為準。
 */

export type PathEntry = {
  /** 入口標記的位置：已經往畫布內縮，整個標記都看得到 */
  x: number;
  y: number;
  /** 在入口處的行進方向（弧度） */
  angle: number;
  /** 入口標記位在路線上的距離 */
  distance: number;
};

/** 入口標記要往畫布內縮多少，才不會被邊緣切掉。 */
const ENTRY_INSET = 34;

const inside = (point: Vec2) =>
  point.x >= 0 && point.x <= WIDTH && point.y >= 0 && point.y <= HEIGHT;

/**
 * 一條線段從畫布外走到畫布內時，是在線段的哪個比例（0–1）跨進來的。
 * 沒有進入畫布就回傳 null。（Liang–Barsky 裁切，只取進入的那一側。）
 */
function entryRatio(from: Vec2, to: Vec2): number | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let enter = 0;
  let leave = 1;

  const clip = (delta: number, near: number, far: number): boolean => {
    if (delta === 0) return near <= 0 && far >= 0;
    const a = near / delta;
    const b = far / delta;
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
    return enter <= leave;
  };

  if (!clip(dx, -from.x, WIDTH - from.x)) return null;
  if (!clip(dy, -from.y, HEIGHT - from.y)) return null;
  return enter;
}

/** 路線進入畫布的那一點（往內縮一點），以及當下的行進方向。 */
export function findPathEntry(path: CompiledPath): PathEntry {
  const { points, cumulative } = path;
  if (path.startDistance !== undefined) {
    const mouth = { x: 0, y: 0, angle: 0, distance: path.startDistance };
    sampleInto(mouth, path, mouth.distance);
    return mouth;
  }
  let distance = 0;

  if (!inside(points[0])) {
    for (let i = 1; i < points.length; i += 1) {
      const ratio = entryRatio(points[i - 1], points[i]);
      if (ratio === null) continue;
      distance = cumulative[i - 1] + ratio * (cumulative[i] - cumulative[i - 1]);
      break;
    }
  }

  const entry: PathEntry = { x: 0, y: 0, angle: 0, distance: 0 };
  entry.distance = Math.min(path.totalLength, distance + ENTRY_INSET);
  sampleInto(entry, path, entry.distance);
  return entry;
}

type Sample = { x: number; y: number; angle: number };

/**
 * 路線上走了 travelled 這麼遠時的座標與方向，寫進 `out`。
 *
 * engine/path 的 pointAtDistance 每次回傳一個新物件、也不給方向；箭頭每幀要取
 * 好幾個點，而且需要知道朝哪邊，所以這裡另外寫一個不配置記憶體的版本。
 */
export function sampleInto(
  out: Sample,
  path: CompiledPath,
  travelled: number,
): void {
  const { points, cumulative } = path;
  const clamped = Math.max(0, Math.min(path.totalLength, travelled));

  let segment = 1;
  while (segment < cumulative.length - 1 && cumulative[segment] < clamped) {
    segment += 1;
  }

  const from = points[segment - 1];
  const to = points[segment];
  const length = cumulative[segment] - cumulative[segment - 1];
  const t = length === 0 ? 0 : (clamped - cumulative[segment - 1]) / length;

  out.x = from.x + (to.x - from.x) * t;
  out.y = from.y + (to.y - from.y) * t;
  out.angle = Math.atan2(to.y - from.y, to.x - from.x);
}

const entryCache = new WeakMap<CompiledLevel, PathEntry[]>();

/** 每條路的入口。跟著關卡算一次就好。 */
export function getPathEntries(level: CompiledLevel): PathEntry[] {
  let entries = entryCache.get(level);
  if (!entries) {
    entries = level.paths.map(findPathEntry);
    entryCache.set(level, entries);
  }
  return entries;
}

export const ENTRANCE_COLOR = "#ca773e";

/**
 * 入口：路面兩側各一根門柱、中間一道門楣，路上一個指向畫面內的大箭頭。
 * 不會動，畫在靜態圖層裡。
 */
export function drawEntranceMarker(
  ctx: CanvasRenderingContext2D,
  entry: PathEntry,
): void {
  const half = PATH_WIDTH / 2 + 3;

  ctx.save();
  ctx.translate(entry.x, entry.y);
  ctx.rotate(entry.angle);

  // 門楣
  ctx.strokeStyle = ENTRANCE_COLOR;
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-12, -half);
  ctx.lineTo(-12, half);
  ctx.stroke();

  // 門柱
  ctx.fillStyle = "#ffffff";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(-12, -half, 8, 0, Math.PI * 2);
  ctx.moveTo(-4, half);
  ctx.arc(-12, half, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 箭頭：暖色底，在任何路面顏色上都看得到。
  ctx.fillStyle = ENTRANCE_COLOR;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(4, -15);
  ctx.lineTo(4, -6);
  ctx.lineTo(-6, -6);
  ctx.lineTo(-6, 6);
  ctx.lineTo(4, 6);
  ctx.lineTo(4, 15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

export const CHEVRON_COUNT = 2;
const CHEVRON_SPACING = 14;
const CHEVRON_START = 67;
const CHEVRON_CYCLE_MS = 1800;

const chevronSample: Sample = { x: 0, y: 0, angle: 0 };

/**
 * 準備階段：入口後面那一段路上的一排 V 形箭頭，往行進方向流動。
 * 減少動態時箭頭停在原位——方向還是看得出來，只是不會動。
 */
export function drawDirectionChevrons(
  ctx: CanvasRenderingContext2D,
  path: CompiledPath,
  entry: PathEntry,
  timeMs: number,
  reducedMotion: boolean,
): void {
  const phase = timeMs / CHEVRON_CYCLE_MS * Math.PI * 2;
  const travel = reducedMotion ? 0 : 3 * (1 - Math.cos(phase));
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  for (let i = 0; i < CHEVRON_COUNT; i++) {
    const distance = entry.distance + CHEVRON_START + i * CHEVRON_SPACING + travel;
    if (distance >= path.totalLength - 40) break;
    sampleInto(chevronSample, path, distance);
    const { x, y, angle } = chevronSample;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    ctx.moveTo(x - 3 * cos + 5 * sin, y - 3 * sin - 5 * cos);
    ctx.lineTo(x + 3 * cos, y + 3 * sin);
    ctx.lineTo(x - 3 * cos - 5 * sin, y - 3 * sin + 5 * cos);
  }
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = ENTRANCE_COLOR;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();
}

export const GOAL_COLOR = "#e2547a";

/**
 * 終點：櫃檯底下一塊圓形的蕾絲墊，外圈一圈粉紅色的環。
 * 「怪要走到這裡、這裡是要守的東西」——不會動，畫在靜態圖層裡。
 */
export function drawGoalMarker(ctx: CanvasRenderingContext2D, end: Vec2): void {
  ctx.save();
  ctx.translate(end.x, end.y);

  // 蕾絲墊的花邊
  ctx.fillStyle = "#fff6ec";
  ctx.beginPath();
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    const x = Math.cos(angle) * 62;
    const y = Math.sin(angle) * 40;
    ctx.moveTo(x + 13, y);
    ctx.arc(x, y, 13, 0, Math.PI * 2);
  }
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(0, 0, 64, 42, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = GOAL_COLOR;
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  ctx.ellipse(0, 0, 56, 35, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.restore();
}

const flyingCache = new WeakMap<CompiledLevel, number[][]>();
const NO_PATHS: number[] = [];

/**
 * 這一波有飛行怪要走哪幾條路（路徑索引）。沒有飛行怪就是空陣列。
 *
 * 結果跟著關卡快取：波表不會變，沒必要每幀重掃一次。
 */
export function flyingPathIndices(
  level: CompiledLevel,
  waveIndex: number,
): number[] {
  let byWave = flyingCache.get(level);
  if (!byWave) {
    byWave = level.spec.waves.map((wave) => {
      const indices: number[] = [];
      for (const group of wave.groups) {
        if (!getEnemy(group.kind).flying) continue;
        const index = group.pathIndex ?? 0;
        if (!indices.includes(index)) indices.push(index);
      }
      return indices;
    });
    flyingCache.set(level, byWave);
  }
  return byWave[waveIndex] ?? NO_PATHS;
}

export const FLIGHT_ROUTE_COLOR = "#8a7fd6";
const FLIGHT_DASH = [4, 12];
const NO_DASH: number[] = [];

/**
 * 飛行航線：飛行怪不走路面，直接從起點飛到終點。這條線平常不存在於畫面上，
 * 所以這一波有飛行怪時畫一條淡淡的虛線，玩家才知道要把打得到的塔擺在哪。
 *
 * 航線本身用的是引擎算好的 level.flightPaths（compileFlightPath），這裡不重算。
 */
export function drawFlightRoutes(
  ctx: CanvasRenderingContext2D,
  level: CompiledLevel,
  pathIndices: number[],
  alpha: number,
): void {
  if (pathIndices.length === 0) return;

  ctx.globalAlpha = alpha;
  ctx.strokeStyle = FLIGHT_ROUTE_COLOR;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.setLineDash(FLIGHT_DASH);
  ctx.beginPath();
  for (const index of pathIndices) {
    const route = level.flightPaths[index];
    if (!route) continue;
    const from = route.points[0];
    const to = route.points[route.points.length - 1];
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
  }
  ctx.stroke();
  ctx.setLineDash(NO_DASH);

  // 航線中段的一對小翅膀，說明「這是天上的路」。
  ctx.fillStyle = FLIGHT_ROUTE_COLOR;
  ctx.beginPath();
  for (const index of pathIndices) {
    const route = level.flightPaths[index];
    if (!route) continue;
    const from = route.points[0];
    const to = route.points[route.points.length - 1];
    // 起點在畫布外，取 45% 的位置大致落在看得到的那一段的中間偏前。
    const x = from.x + (to.x - from.x) * 0.45;
    const y = from.y + (to.y - from.y) * 0.45;
    ctx.moveTo(x - 3, y);
    ctx.ellipse(x - 12, y - 4, 10, 5, 0.4, 0, Math.PI * 2);
    ctx.moveTo(x + 22, y - 4);
    ctx.ellipse(x + 12, y - 4, 10, 5, -0.4, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.globalAlpha = 1;
}
