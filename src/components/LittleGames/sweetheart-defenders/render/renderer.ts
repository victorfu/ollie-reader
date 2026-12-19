import { DEN_MOUTH } from "../engine/path";
import { canHitFlying } from "../engine/targeting";
import { nearCounter } from "../engine/waveStatus";
import { drawEncounter } from "./encounter";
import { drawOven, drawPatrol, drawSlam } from "./patrol";
import {
  HEIGHT,
  SLOT_RADIUS,
  TOWER_SPRITE_SIZE,
  WIDTH,
} from "../constants";
import {
  ARCHETYPE_BY_ELEMENT,
  ATTACK_STYLE_BY_ARCHETYPE,
  ELEMENT_COLOR,
} from "../data/elements";
import { getEnemy } from "../data/enemies";
import { getCharacter } from "../data/characters";
import {
  getTowerStatsAtSlot,
  type CompiledLevel,
} from "../engine/simulation";
import type { BattleState, Vec2 } from "../types";
import { drawPaths, roadSamples, tintRoad } from "./roads";
import { drawEnemy } from "./enemyArt";
import {
  drawDirectionChevrons,
  drawEntranceMarker,
  drawFlightRoutes,
  drawGoalMarker,
  flyingPathIndices,
  getPathEntries,
} from "./pathMarkers";
import {
  drawAnimatedProps,
  drawStaticProps,
  drawZoneBases,
  drawZones,
} from "./scene";
import { roundedRect } from "./shapes";
import { DEN, OUTPOSTS, TERRAIN, sceneUrl } from "./battleArt";
import { getSprite } from "./sprites";
import {
  createStaticLayerCache,
  type StaticLayerCache,
} from "./staticLayer";
import {
  createBuffTracker,
  drawBuffMark,
  drawImpact,
  drawLevelPips,
  drawMuzzle,
} from "./towerFx";

export type ScoutRoute = { index: number; flying: boolean };

export type ViewState = {
  scoutRoute?: ScoutRoute;
  movingFrom?: string | null;
  dragTarget?: Vec2 | null;
  /** 被點開的塔位；會畫出射程圈 */
  selectedSlotId: string | null;
  /** 滑鼠停在哪個塔位 */
  hoveredSlotId: string | null;
  /** 正在挑選要放的角色；用來預覽射程 */
  previewCharacterId: string | null;
  /**
   * 使用者要求減少動態（prefers-reduced-motion）。
   *
   * 開著時不畫受擊閃白、不畫大範圍的實心閃光，光環也不往外掃——絕招放下去
   * 仍然看得到一圈標記，只是不會整片畫面閃一下。怪不跳、路上的方向箭頭與
   * 場景裡的氣球花瓣也都停住。
   */
  reducedMotion?: boolean;
};

/**
 * 減少動態時，半徑超過這個值的實心閃光改畫成不會動的細圈。
 *
 * 塔的普攻濺射（最大 81 × 專精 1.7 ≈ 138）與灼燒（42）留著，那些是局部的
 * 命中回饋；絕招的範圍（重砲 195 起跳、糖漿大浪 290 以上）與烤箱口才是會
 * 蓋掉一大片畫面的那種。
 */
const REDUCED_MOTION_FLASH_RADIUS = 150;

/** 預設的靜態圖層快取。整個遊戲同時只有一張戰鬥畫布，共用一份就夠。 */
const defaultStaticLayer = createStaticLayerCache();
const paintedScene = new WeakMap<StaticLayerCache, number>();
function backdrop(level: CompiledLevel) {
  return (level.spec.chapter || level.spec.id === "shop-path") && getSprite(sceneUrl(level.spec));
}
const buffTracker = createBuffTracker();

/**
 * 畫一幀。
 *
 * 這個函式每秒被呼叫 60 次，所以繪製路徑上不建立陣列、閉包或漸層物件：
 * 不會變的東西（地板、路面、裝飾、標記）在靜態圖層裡只畫一次，會變的東西
 * 用 for 迴圈直接讀模擬狀態。
 *
 * `staticLayer` 平常不用傳；測試會注入自己的快取來確認靜態圖層沒有被重畫。
 */
export function renderBattle(
  ctx: CanvasRenderingContext2D,
  state: BattleState,
  level: CompiledLevel,
  view: ViewState,
  staticLayer: StaticLayerCache = defaultStaticLayer,
): void {
  const reducedMotion = view.reducedMotion === true;

  // 首次解碼完成時更新備援地板。
  if (level.spec.chapter || level.spec.id === "shop-path") {
    const ready = Number(!!backdrop(level)) + 2 * Number(!!getSprite(DEN))
      + 4 * Number(!!getSprite(TERRAIN)) + 8 * Number(!!getSprite(OUTPOSTS));
    if (ready !== (paintedScene.get(staticLayer) ?? 0)) {
      paintedScene.set(staticLayer, ready);
      staticLayer.invalidate();
    }
  }
  // The scene fills the DOM behind the transparent playfield, including its margins.
  if (backdrop(level)) ctx.clearRect(0, 0, WIDTH, HEIGHT);
  staticLayer.draw(ctx, level, paintStaticLayer);
  if (!level.spec.chapter && !backdrop(level)) drawAnimatedProps(ctx, level.spec, state.timeMs, reducedMotion);
  if (state.encounter) drawEncounter(ctx, state.encounter, state.enemies, reducedMotion, level);
  if (level.spec.elite && state.patrol) drawOven(ctx, state.patrol);
  drawZones(ctx, level, state, reducedMotion);
  if (view.scoutRoute) drawScoutRoute(ctx, level, view.scoutRoute);
  else drawRouteHints(ctx, state, level, reducedMotion);
  drawCounter(ctx, level, state);
  drawSlots(ctx, state, level, view);

  drawEffects(ctx, state, "heal", reducedMotion);
  drawEffects(ctx, state, "splash", reducedMotion);
  if (state.patrol?.slam) drawSlam(ctx, state.patrol.slam, reducedMotion);
  drawEnemies(ctx, state, level, reducedMotion);
  drawTowers(ctx, state, level, reducedMotion);
  if (state.patrol) drawPatrol(ctx, state.patrol, reducedMotion ? 0 : state.timeMs, view.dragTarget);
  drawProjectiles(ctx, state);
  drawBeams(ctx, state);
  drawEffects(ctx, state, "pop", reducedMotion);
  drawEffects(ctx, state, "steal", reducedMotion);
  drawRangePreview(ctx, state, level, view);
}

/**
 * 整場不會變的東西。由靜態圖層快取呼叫：正常情況下一場只跑一次
 * （加上每次畫布尺寸改變）。
 *
 * 順序就是前後層次：地板 → 裝飾 → 路面 → 終點的墊子 → 入口的門 → 地形區的底。
 */
export function paintStaticLayer(
  ctx: CanvasRenderingContext2D,
  level: CompiledLevel,
): void {
  const { theme } = level.spec;

  const scene = backdrop(level);
  if (scene) {
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
  } else {
    drawFloor(ctx, theme.floor, theme.floorEdge);
    drawStaticProps(ctx, level.spec);
  }
  const den = getSprite(DEN);
  drawPaths(ctx, level, !!den);

  // 多條路常常共用同一個終點；同一點只畫一塊墊子。
  for (let i = 0; i < level.paths.length; i += 1) {
    const end = endOf(level.paths[i].points);
    let drawn = false;
    for (let j = 0; j < i; j += 1) {
      const other = endOf(level.paths[j].points);
      if (other.x === end.x && other.y === end.y) drawn = true;
    }
    if (!drawn && !getSprite(OUTPOSTS)) drawGoalMarker(ctx, end);
  }

  const terrain = getSprite(TERRAIN);
  const entries = getPathEntries(level);

  ctx.save();
  ctx.imageSmoothingQuality = "high";
  for (const entry of entries) {
    if (den) {
      const left = Math.max(0, entry.x - DEN_MOUTH.x);
      const top = Math.max(0, entry.y - DEN_MOUTH.y);
      ctx.save();
      ctx.shadowColor = "#321c0f55";
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 3;
      ctx.drawImage(den, left, top, 91, 91);
      ctx.restore();
      continue;
    }
    if (!terrain) {
      drawEntranceMarker(ctx, entry);
      continue;
    }
    ctx.save();
    ctx.translate(entry.x, entry.y);
    ctx.rotate(entry.angle - Math.PI / 2);
    ctx.drawImage(terrain, 1500, 16, 612, 690, -16, -14, 32, 36);
    ctx.restore();
  }
  if (!terrain) {
    ctx.restore();
    drawZoneBases(ctx, level.spec.zones ?? NO_ZONES);
    return;
  }
  for (const zone of level.spec.zones ?? NO_ZONES) {
    const pool = zone.kind === "sugarPool";
    const r = zone.radius * (pool ? 0.72 : 0.65);
    ctx.drawImage(terrain, pool ? 0 : 728, 0, 720, 720, zone.x - r, zone.y - r, 2 * r, 2 * r);
  }
  ctx.restore();
}

const NO_ZONES: never[] = [];

const SLOT_DASH = [5, 5];
const RANGE_DASH = [8, 6];
const NO_DASH: number[] = [];

function endOf(points: Vec2[]): Vec2 {
  return points[points.length - 1];
}

function drawFloor(
  ctx: CanvasRenderingContext2D,
  floor: string,
  floorEdge: string,
): void {
  ctx.fillStyle = floor;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // 淡淡的磁磚格線，讓大片地板不會太空。
  ctx.strokeStyle = floorEdge;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  for (let x = 80; x < WIDTH; x += 80) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, HEIGHT);
  }
  for (let y = 80; y < HEIGHT; y += 80) {
    ctx.moveTo(0, y);
    ctx.lineTo(WIDTH, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function tracePolyline(ctx: CanvasRenderingContext2D, points: Vec2[]): void {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i].x, points[i].y);
  }
}

/**
 * 路線提示。
 *
 * - 準備階段：每個入口後面一排流動的 V 形箭頭——「怪會從這裡進來、往這邊走」。
 * - 這一波（準備中就是即將開始的那一波）有飛行怪：畫出牠們的直線航線。
 *   準備階段畫得明顯一點；開打之後淡下來，還看得到但不搶畫面。
 */
function drawRouteHints(
  ctx: CanvasRenderingContext2D,
  state: BattleState,
  level: CompiledLevel,
  reducedMotion: boolean,
): void {
  const prep = state.phase === "prep";

  if (prep || state.phase === "wave") {
    drawFlightRoutes(
      ctx,
      level,
      flyingPathIndices(level, state.waveIndex),
      prep ? 0.6 : 0.28,
    );
  }

  if (!prep) return;

  const entries = getPathEntries(level);
  const groups = level.spec.waves[state.waveIndex].groups;
  for (let i = 0; i < level.paths.length; i += 1) {
    let active = false;
    for (const group of groups) {
      if ((group.pathIndex ?? 0) === i && !getEnemy(group.kind).flying) {
        active = true;
        break;
      }
    }
    if (!active) continue;
    drawDirectionChevrons(
      ctx,
      level.paths[i],
      entries[i],
      state.timeMs,
      reducedMotion,
    );
  }
}

// Cache the painted centre line. The simulation still measures range on
// the movement path, independently of the cosmetic bends in the ground.
const centreLines = new WeakMap<CompiledLevel, Vec2[][]>();
function drawScoutRoute(
  ctx: CanvasRenderingContext2D, level: CompiledLevel, route: ScoutRoute, covered = false,
) {
  let lines = centreLines.get(level);
  if (!lines) {
    const entries = getPathEntries(level);
    lines = level.paths.map((path, i) => roadSamples([entries[i], ...path.points.slice(1)]));
    centreLines.set(level, lines);
  }
  const points = route.flying ? level.flightPaths[route.index].points : lines[route.index];
  ctx.save();
  ctx.lineJoin = ctx.lineCap = "round";
  tracePolyline(ctx, points);
  ctx.lineWidth = 14;
  ctx.strokeStyle = covered ? "#075d4e" : route.flying ? "#694493" : "#894421";
  ctx.stroke();
  ctx.lineWidth = 7;
  if (route.flying) ctx.setLineDash([10, 19]);
  ctx.strokeStyle = covered ? "#8affdb" : route.flying ? "#f3deff" : "#ffcf63";
  ctx.stroke();
  ctx.restore();
}

export function renderScoutMap(
  ctx: CanvasRenderingContext2D, level: CompiledLevel, route: ScoutRoute,
  spot?: { x: number; y: number; range: number },
) {
  ctx.save();
  paintStaticLayer(ctx, level);
  drawScoutRoute(ctx, level, route);
  if (spot) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(spot.x, spot.y, spot.range, 0, Math.PI * 2);
    ctx.fillStyle = "#0a80682b";
    ctx.fill();
    ctx.strokeStyle = "#125640";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.clip();
    drawScoutRoute(ctx, level, route, true);
    ctx.restore();
  }
  drawCounter(ctx, level, { cakes: 0 });
  ctx.restore();
}

/** 路徑終點的櫃檯，上面擺著剩下的蛋糕。 */
function drawCounter(
  ctx: CanvasRenderingContext2D,
  level: CompiledLevel,
  state: Pick<BattleState, "cakes">,
): void {
  const points = level.paths[0].points;
  const end = points[points.length - 1];

  ctx.save();
  ctx.translate(end.x, end.y);
  const outposts = getSprite(OUTPOSTS);
  if (outposts) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(outposts, 1024, 512, 512, 512, -54, Math.max(-78, -end.y), 108, 108);
    ctx.restore();
    return;
  }

  ctx.fillStyle = "#f6e3cf";
  ctx.strokeStyle = "#cba985";
  ctx.lineWidth = 2;
  roundedRect(ctx, -58, -18, 116, 38, 10);
  ctx.fill();
  ctx.stroke();

  // 一塊小蛋糕代表一條命，最多畫 6 塊，其餘用數字補。
  const shown = Math.min(state.cakes, 6);
  for (let i = 0; i < shown; i += 1) {
    const x = -45 + i * 17;
    ctx.fillStyle = "#ffd3e2";
    roundedRect(ctx, x, -34, 13, 16, 4);
    ctx.fill();
    ctx.fillStyle = "#e2547a";
    ctx.beginPath();
    ctx.arc(x + 6.5, -35, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // 多出來的蛋糕寫在櫃檯正面，不寫在櫃檯右邊。十二張地圖有十一張的路徑終點
  // 在 x≈1210，櫃檯右緣離畫布只剩 7px——擺在外側的字會被畫布裁掉，只留一根
  // 小黑槓黏在畫面邊上。櫃檯本身一定在畫布內，寫在它身上就永遠切不到。
  if (state.cakes > 6) {
    ctx.fillStyle = "#7a5b46";
    ctx.font = "bold 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // 櫃檯正面是 -18..20，中心在 1。字級小、又是深棕配米色，不會蓋掉櫃檯的形狀。
    ctx.fillText(`+${state.cakes - 6}`, 0, 1);
  }

  ctx.restore();
}

function drawSlots(
  ctx: CanvasRenderingContext2D,
  state: BattleState,
  level: CompiledLevel,
  view: ViewState,
): void {
  for (const slot of level.slots) {
    if (isOccupied(state, slot.id)) continue;

    const shop = level.spec.id === "shop-path" || !!level.spec.chapter;
    const isHovered = view.hoveredSlotId === slot.id;
    const isSelected = view.selectedSlotId === slot.id;

    ctx.save();
    ctx.translate(slot.x, slot.y);

    const icons = shop && getSprite(OUTPOSTS);
    if (isSelected || isHovered) {
      ctx.fillStyle = isSelected ? "#43edba" : "#ffed87";
      ctx.beginPath();
      ctx.ellipse(0, 5, SLOT_RADIUS + 8, 20, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (icons) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(icons, 0, 0, 512, 512, -37, -42, 74, 74);
      ctx.restore();
      continue;
    } else {
      ctx.fillStyle = "#fff0c9";
      ctx.beginPath();
      ctx.arc(0, 0, SLOT_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#d99a53";
      ctx.lineWidth = 2;
      ctx.setLineDash(SLOT_DASH);
      ctx.stroke();
      ctx.setLineDash(NO_DASH);
    }

    // 空塔位的加號
    ctx.strokeStyle = isSelected ? "#186855" : "#8e491f";
    ctx.lineCap = "round";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-7, 0);
    ctx.lineTo(7, 0);
    ctx.moveTo(0, -7);
    ctx.lineTo(0, 7);
    ctx.stroke();

    ctx.restore();
  }
}

/** 塔最多十幾座，線性找一遍比每幀建一個 Set 便宜。 */
function isOccupied(state: BattleState, slotId: string): boolean {
  for (let i = 0; i < state.towers.length; i += 1) {
    if (state.towers[i].slotId === slotId) return true;
  }
  return false;
}

function drawTowers(
  ctx: CanvasRenderingContext2D,
  state: BattleState,
  level: CompiledLevel,
  reducedMotion: boolean,
): void {
  const cheered = buffTracker.update(state, level);

  for (const tower of state.towers) {
    const slot = level.slotById.get(tower.slotId);
    const pet = getCharacter(tower.characterId);
    if (!slot || !pet) continue;

    const element = pet.elements[0];
    const archetype = ARCHETYPE_BY_ELEMENT[element];
    // 開火後短暫放大，給一點「打出去了」的手感。
    const punch = reducedMotion ? 1 : 1 + (tower.recoilMs / 120) * 0.12;

    ctx.save();
    ctx.translate(slot.x, slot.y);

    const sprite = getSprite(pet.sprite);
    const bases = getSprite(OUTPOSTS);
    if (bases) {
      // Six 512px tiles: vacant plot, four tower tiers, bakery gate.
      const tier = Math.min(tower.level, 4);
      const width = 78 + tier * 3;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bases, (tier % 3) * 512, Math.floor(tier / 3) * 512, 512, 512,
        -width / 2, 30 - width * 0.76, width, width * 0.85);
    }
    const size = (bases ? 46 + tower.level : TOWER_SPRITE_SIZE) * punch;
    const lift = bases ? Math.min(20 + tower.level * 2, slot.y - size / 2) : 0;
    ctx.save();
    ctx.translate(0, -lift);
    if (sprite) {
      const scale = size / Math.max(sprite.width, sprite.height);
      const w = sprite.width * scale;
      const h = sprite.height * scale;
      ctx.save();
      if (!reducedMotion) {
        const recoil = tower.recoilMs / 120;
        const angle = tower.shotAngle ?? -Math.PI / 2;
        const kick = archetype === "cannon" || archetype === "burst" ? 9 : 4;
        const bounce = Math.sin(state.timeMs / 380 + slot.x) * 1.4;
        ctx.translate(-Math.cos(angle) * kick * recoil, -Math.sin(angle) * kick * recoil - bounce);
        ctx.rotate(Math.cos(angle) * -0.18 * recoil);
      }
      ctx.drawImage(sprite, -w / 2, -h / 2, w, h);
      ctx.restore();
    } else {
      ctx.fillStyle = ELEMENT_COLOR[element];
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // 攻速被加快的塔：應援塔圈到的、全場大合唱中的、自己開了彈幕的。
    // 應援塔本身不攻擊，沒有攻速可加，不標。
    if (
      archetype !== "cheer" &&
      (cheered.has(tower.slotId) || state.choirMs > 0 || tower.frenzyMs > 0)
    ) {
      drawBuffMark(ctx, state.timeMs, reducedMotion);
    }

    drawLevelPips(ctx, tower.level);
    if (!reducedMotion && tower.shotAngle !== undefined && tower.recoilMs > 0) {
      ctx.rotate(tower.shotAngle + Math.PI / 2);
    }
    drawMuzzle(
      ctx,
      ATTACK_STYLE_BY_ARCHETYPE[archetype],
      ELEMENT_COLOR[element],
      tower.recoilMs,
    );

    ctx.restore();
  }
}

function drawEnemies(
  ctx: CanvasRenderingContext2D,
  state: BattleState,
  level: CompiledLevel,
  reducedMotion: boolean,
): void {
  for (const enemy of state.enemies) {
    const spec = getEnemy(enemy.kind);
    // 圖片尚未載入或載入失敗時，沿用程式造型。
    const sprite = spec.sprite ? getSprite(spec.sprite) : null;
    if (nearCounter(enemy)) {
      ctx.save();
      ctx.strokeStyle = "#c41632";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(enemy.x, enemy.y + spec.radius * 0.6, spec.radius + 6, spec.radius * 0.6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    const start = level.paths[enemy.pathIndex]?.startDistance;
    const fromMouth = start === undefined ? Infinity : enemy.distance - (spec.flying ? 0 : start);
    if (enemy.boosted && fromMouth > spec.radius + 20) {
      ctx.save();
      ctx.translate(enemy.x, enemy.y);
      const route = level.paths[enemy.pathIndex];
      let i = 1;
      while (i < route.points.length - 1 && route.cumulative[i] < enemy.distance) i++;
      const a = route.points[i - 1];
      const b = route.points[i];
      ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
      const offset = reducedMotion ? 0 : (state.timeMs % 350) / 50;
      ctx.strokeStyle = "#9b2bbf";
      ctx.lineCap = "round";
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let i = 0; i < 2; i++) {
        const x = -spec.radius - offset - 10 * i;
        ctx.moveTo(x - 6, -6);
        ctx.lineTo(x, 0);
        ctx.lineTo(x - 6, 6);
      }
      ctx.stroke();
      ctx.restore();
    }
    drawEnemy(
      ctx,
      enemy,
      spec,
      state.timeMs,
      reducedMotion,
      sprite,
      sprite?.width ?? 0,
      sprite?.height ?? 0,
      fromMouth,
    );
  }
}

function drawProjectiles(
  ctx: CanvasRenderingContext2D,
  state: BattleState,
): void {
  for (const projectile of state.projectiles) {
    const t = Math.min(1, projectile.progress);
    const x = projectile.x + (projectile.targetX - projectile.x) * t;
    // 拋物線：飛到一半時最高。
    const lift = projectile.arc * Math.sin(Math.PI * t);
    const y = projectile.y + (projectile.targetY - projectile.y) * t - lift;

    ctx.save();
    ctx.fillStyle = projectile.color;

    switch (projectile.style) {
      case "bolt": {
        // 又細又快的電光，帶一小段拖尾
        const tailX = x - (projectile.targetX - projectile.x) * 0.05;
        const tailY = y - (projectile.targetY - projectile.y) * 0.05;
        ctx.strokeStyle = projectile.color;
        ctx.lineWidth = projectile.radius * 0.9;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(x, y);
        ctx.stroke();
        break;
      }

      case "syrupBlob": {
        // 黏稠的球，飛行時上下晃
        const wobble = Math.sin(t * Math.PI * 4) * projectile.radius * 0.35;
        ctx.beginPath();
        ctx.ellipse(
          x,
          y,
          projectile.radius * 1.2,
          projectile.radius + wobble,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        break;
      }

      case "note": {
        // 飄上去的音符：一個實心頭 + 一根桿子
        ctx.globalAlpha = 1 - t * 0.4;
        ctx.beginPath();
        ctx.ellipse(
          x,
          y,
          projectile.radius,
          projectile.radius * 0.8,
          -0.4,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.strokeStyle = projectile.color;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(x + projectile.radius * 0.8, y);
        ctx.lineTo(x + projectile.radius * 0.8, y - projectile.radius * 2.4);
        ctx.stroke();
        break;
      }

      case "mortar": {
        // 砲彈本體 + 地面上的落點影子
        ctx.globalAlpha = 0.18;
        ctx.beginPath();
        ctx.ellipse(
          projectile.x + (projectile.targetX - projectile.x) * t,
          projectile.y + (projectile.targetY - projectile.y) * t,
          projectile.radius * 1.1,
          projectile.radius * 0.4,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(x, y, projectile.radius, 0, Math.PI * 2);
        ctx.fill();
        break;
      }

      case "shard": {
        // 又大又鈍的晶石，邊飛邊轉
        ctx.translate(x, y);
        ctx.rotate(t * Math.PI * 2);
        ctx.beginPath();
        ctx.moveTo(0, -projectile.radius);
        ctx.lineTo(projectile.radius * 0.7, 0);
        ctx.lineTo(0, projectile.radius);
        ctx.lineTo(-projectile.radius * 0.7, 0);
        ctx.closePath();
        ctx.fill();
        break;
      }

      default: {
        ctx.beginPath();
        ctx.arc(x, y, projectile.radius, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
    }

    ctx.restore();

    // 快飛到的時候在落點畫命中特效，每種飛行道具的樣子不同。
    drawImpact(ctx, projectile);
  }
}

/** 狙擊的光束與連鎖的跳彈：瞬間畫一條折線，然後很快淡掉。 */
function drawBeams(ctx: CanvasRenderingContext2D, state: BattleState): void {
  for (const beam of state.beams) {
    if (beam.points.length < 2) continue;

    const fade = 1 - beam.ageMs / beam.lifeMs;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // 外層寬一點、比較透明，內層細一點、接近白色，看起來才會亮。
    ctx.globalAlpha = fade * 0.55;
    ctx.strokeStyle = beam.color;
    ctx.lineWidth = beam.width * 2.4;
    strokePolyline(ctx, beam.points);

    ctx.globalAlpha = fade;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = beam.width;
    strokePolyline(ctx, beam.points);

    ctx.restore();
  }
}

function strokePolyline(ctx: CanvasRenderingContext2D, points: Vec2[]): void {
  tracePolyline(ctx, points);
  ctx.stroke();
}

function drawEffects(
  ctx: CanvasRenderingContext2D,
  state: BattleState,
  kind: "splash" | "pop" | "steal" | "heal",
  reducedMotion: boolean,
): void {
  for (const effect of state.effects) {
    if (effect.kind !== kind) continue;

    const progress = effect.ageMs / effect.lifeMs;

    if (kind === "steal") {
      // 被偷蛋糕時往上飄的紅色驚嘆號
      ctx.globalAlpha = 1 - progress;
      ctx.fillStyle = effect.color;
      ctx.font = "bold 20px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("🍰", effect.x, effect.y - progress * 26);
      ctx.globalAlpha = 1;
      continue;
    }

    if (kind === "heal") {
      // 應援塔的光環：一圈往外擴的細環，不要用實心蓋住底下的塔
      ctx.globalAlpha = (1 - progress) * 0.5;
      ctx.strokeStyle = effect.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(
        effect.x,
        effect.y,
        // 減少動態：圈固定在最終大小慢慢淡掉，不從中心往外掃。
        reducedMotion
          ? effect.radius
          : effect.radius * (0.35 + progress * 0.65),
        0,
        Math.PI * 2,
      );
      ctx.stroke();
      ctx.globalAlpha = 1;
      continue;
    }

    if (kind === "pop") {
      drawCrumbs(ctx, effect, progress);
      continue;
    }

    if (reducedMotion && effect.radius > REDUCED_MOTION_FLASH_RADIUS) {
      // 大範圍的招：只留一圈不會動的細線標出範圍，不整片閃。
      ctx.globalAlpha = (1 - progress) * 0.5;
      ctx.strokeStyle = effect.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(effect.x, effect.y, effect.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      continue;
    }

    ctx.globalAlpha = (1 - progress) * 0.35;
    ctx.fillStyle = effect.color;
    ctx.beginPath();
    ctx.arc(
      effect.x,
      effect.y,
      reducedMotion ? effect.radius : effect.radius * (0.5 + progress * 0.6),
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

const CRUMB_COUNT = 7;

/**
 * 糖果碎屑。
 *
 * 位置完全由 effect 的 uid 推導出來，所以不需要在 BattleState 裡養一份粒子
 * 陣列——模擬層乾淨、存檔小、測試也不用管它。每隻怪的 uid 不同，噴出來的
 * 方向自然就不一樣。
 */
function drawCrumbs(
  ctx: CanvasRenderingContext2D,
  effect: BattleState["effects"][number],
  progress: number,
): void {
  // 先快後慢，像真的被彈飛出去。
  const eased = 1 - (1 - progress) * (1 - progress);
  const fade = 1 - progress;

  ctx.save();
  ctx.fillStyle = effect.color;
  ctx.globalAlpha = fade;

  for (let i = 0; i < CRUMB_COUNT; i += 1) {
    // uid 當亂數種子：同一個爆點每幀算出來都一樣，不同爆點又各自不同。
    const seed = effect.uid * 37 + i * 61;
    const angle = ((seed % 360) / 360) * Math.PI * 2;
    const reach = effect.radius * (0.7 + ((seed % 7) / 7) * 0.8);
    const size = 1.6 + ((seed % 5) / 5) * 2.2;

    const x = effect.x + Math.cos(angle) * reach * eased;
    // 加一點重力，碎屑會往下掉而不是平平散開。
    const y =
      effect.y + Math.sin(angle) * reach * eased + progress * progress * 14;

    ctx.beginPath();
    ctx.arc(x, y, size * fade, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * 選到某個塔位時畫出射程圈：已有塔就看塔的，還沒放就預覽要放的那隻。
 * 射程一律走 getTowerStatsAtSlot，所以糖霜池的加成會反映在圈的大小上。
 */
function drawRangePreview(
  ctx: CanvasRenderingContext2D,
  state: BattleState,
  level: CompiledLevel,
  view: ViewState,
): void {
  if (!view.selectedSlotId) return;

  const slot = level.slotById.get(view.selectedSlotId);
  if (!slot) return;

  let tower = null;
  for (let i = 0; i < state.towers.length; i += 1) {
    if (state.towers[i].slotId === (view.movingFrom ?? view.selectedSlotId)) tower = state.towers[i];
  }
  const pet = tower
    ? getCharacter(tower.characterId)
    : view.previewCharacterId
      ? getCharacter(view.previewCharacterId)
      : null;
  if (!pet) return;

  const stats = getTowerStatsAtSlot(
    level,
    view.selectedSlotId,
    pet,
    tower?.level ?? 1,
    tower?.spec ?? null,
    tower?.mastery,
  );

  ctx.fillStyle = "rgba(22,167,139,0.16)";
  ctx.beginPath();
  ctx.arc(slot.x, slot.y, stats.range, 0, Math.PI * 2);
  ctx.fill();

  if (typeof ctx.clip === "function") {
    ctx.save();
    ctx.clip();
    if (stats.archetype !== "cheer") {
      if (view.scoutRoute) {
        if (!view.scoutRoute.flying || canHitFlying(stats.archetype)) {
          drawScoutRoute(ctx, level, view.scoutRoute, true);
        }
      } else {
        tintRoad(ctx, level, "rgba(51,245,182,0.38)");
      }
      if (!view.scoutRoute && canHitFlying(stats.archetype)) {
        for (const index of flyingPathIndices(level, state.waveIndex)) {
          tracePolyline(ctx, level.flightPaths[index].points);
          ctx.lineWidth = 7;
          ctx.strokeStyle = "#076853";
          ctx.stroke();
          ctx.lineWidth = 3;
          ctx.strokeStyle = "#90ffdc";
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }
  ctx.strokeStyle = "#086a5c";
  ctx.lineWidth = 2;
  ctx.setLineDash(RANGE_DASH);
  ctx.beginPath();
  ctx.arc(slot.x, slot.y, stats.range, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash(NO_DASH);
}
