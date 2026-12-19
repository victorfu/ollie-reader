import { SLOT_RADIUS } from "../constants";
import { getCharacter } from "../data/characters";
import {
  getTowerStatsAtSlot,
  type CompiledLevel,
} from "../engine/simulation";
import type { AttackStyle, BattleState, LiveTower, Projectile } from "../types";
import { roundedRect } from "./shapes";

/**
 * 塔的回饋：等級、開火、命中、被應援加成。
 *
 * 這些都只讀模擬狀態裡本來就有的欄位（level、recoilMs、frenzyMs、
 * projectile.progress…），不需要引擎多吐任何事件。
 */

// === 等級 ===

export const PIP_COLOR = "#ffb020";
export const SPEC_STAR_COLOR = "#ff6f9f";
const PIP_EMPTY = "rgba(255,255,255,0.35)";
const PIP_PLATE = "rgba(40,28,36,0.6)";

/**
 * 塔底下的等級牌：深色小膠囊上三個點，升一級亮一顆；4 級（專精）多一顆星。
 *
 * 以前只畫亮的點——1 級的塔底下一顆小黃點，看不出「還能再升」。現在空的格子
 * 也畫出來，進度一眼就懂。
 */
export function drawLevelPips(
  ctx: CanvasRenderingContext2D,
  level: number,
): void {
  const y = SLOT_RADIUS + 9;
  const filled = Math.min(3, level);
  const hasStar = level >= 4;
  const width = hasStar ? 44 : 32;

  ctx.fillStyle = PIP_PLATE;
  roundedRect(ctx, -width / 2, y - 6, width, 12, 6);
  ctx.fill();

  const startX = -width / 2 + 8;

  if (filled < 3) {
    ctx.fillStyle = PIP_EMPTY;
    ctx.beginPath();
    for (let i = filled; i < 3; i += 1) {
      ctx.moveTo(startX + i * 8 + 2.6, y);
      ctx.arc(startX + i * 8, y, 2.6, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  ctx.fillStyle = PIP_COLOR;
  ctx.beginPath();
  for (let i = 0; i < filled; i += 1) {
    ctx.moveTo(startX + i * 8 + 3, y);
    ctx.arc(startX + i * 8, y, 3, 0, Math.PI * 2);
  }
  ctx.fill();

  if (hasStar) {
    ctx.fillStyle = SPEC_STAR_COLOR;
    traceStar(ctx, startX + 27, y, 5.5);
    ctx.fill();
  }
}

/** 五角星的路徑。 */
function traceStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const reach = i % 2 === 0 ? size : size * 0.45;
    const px = x + Math.cos(angle) * reach;
    const py = y + Math.sin(angle) * reach;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

// === 開火 ===

type FxPainter = (
  ctx: CanvasRenderingContext2D,
  color: string,
  /** 0 → 1：特效從出現到消失 */
  t: number,
) => void;

const MUZZLE_Y = -SLOT_RADIUS - 6;

/**
 * 每種打法開火瞬間在塔上冒出來的東西。形狀各不相同——就算看不清楚飛出去的
 * 是什麼，光看塔頭上那一下也分得出誰在開火。原點在塔的中心。
 *
 * 以 AttackStyle 為鍵，新增打法時沒補會編譯失敗。
 */
export const MUZZLE_ART: Record<AttackStyle, { look: string; paint: FxPainter }> = {
  bolt: {
    look: "塔頂迸出四道短短的電光",
    paint: (ctx, color, t) => {
      const reach = 7 + t * 9;
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      for (let i = 0; i < 4; i += 1) {
        const angle = -Math.PI / 2 + (i - 1.5) * 0.55;
        ctx.moveTo(Math.cos(angle) * 5, MUZZLE_Y + Math.sin(angle) * 5);
        ctx.lineTo(Math.cos(angle) * reach, MUZZLE_Y + Math.sin(angle) * reach);
      }
      ctx.stroke();
    },
  },
  syrupBlob: {
    look: "塔頂噴出三顆往外散的糖漿滴",
    paint: (ctx, color, t) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = -1; i <= 1; i += 1) {
        const x = i * (8 + t * 9);
        const y = MUZZLE_Y - 4 - t * 8 + Math.abs(i) * 5;
        ctx.moveTo(x + 4.5, y);
        ctx.arc(x, y, 4.5 - t * 2, 0, Math.PI * 2);
      }
      ctx.fill();
    },
  },
  groundPulse: {
    look: "塔腳邊冒出一圈六片小葉子",
    paint: (ctx, color, t) => {
      const reach = SLOT_RADIUS + 6 + t * 12;
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const angle = (i / 6) * Math.PI * 2;
        const x = Math.cos(angle) * reach;
        const y = Math.sin(angle) * reach;
        ctx.moveTo(x + 5, y);
        ctx.ellipse(x, y, 5, 2.6, angle, 0, Math.PI * 2);
      }
      ctx.fill();
    },
  },
  beam: {
    look: "塔頂一個細長的十字閃光",
    paint: (ctx, color, t) => {
      const long = 20 - t * 8;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-long, MUZZLE_Y);
      ctx.lineTo(0, MUZZLE_Y - 3);
      ctx.lineTo(long, MUZZLE_Y);
      ctx.lineTo(0, MUZZLE_Y + 3);
      ctx.closePath();
      ctx.moveTo(0, MUZZLE_Y - long * 0.7);
      ctx.lineTo(3, MUZZLE_Y);
      ctx.lineTo(0, MUZZLE_Y + long * 0.7);
      ctx.lineTo(-3, MUZZLE_Y);
      ctx.closePath();
      ctx.fill();
    },
  },
  note: {
    look: "塔頂飄起一個八分音符",
    paint: (ctx, color, t) => {
      const y = MUZZLE_Y - 4 - t * 12;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(-3, y, 5, 3.8, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(1.5, y);
      ctx.lineTo(1.5, y - 13);
      ctx.lineTo(8, y - 10);
      ctx.stroke();
    },
  },
  mortar: {
    look: "塔頂冒出一團三顆灰白色的煙",
    paint: (ctx, _color, t) => {
      ctx.fillStyle = "#e9e1da";
      ctx.beginPath();
      ctx.arc(-7 - t * 4, MUZZLE_Y - 2 - t * 6, 6 + t * 3, 0, Math.PI * 2);
      ctx.moveTo(14 + t * 8, MUZZLE_Y - 4 - t * 8);
      ctx.arc(7 + t * 4, MUZZLE_Y - 4 - t * 8, 7 + t * 4, 0, Math.PI * 2);
      ctx.moveTo(5 + t * 2, MUZZLE_Y - 12 - t * 10);
      ctx.arc(0, MUZZLE_Y - 12 - t * 10, 5 + t * 2, 0, Math.PI * 2);
      ctx.fill();
    },
  },
  shard: {
    look: "塔頂彈出三片尖尖的晶石碎片",
    paint: (ctx, color, t) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = -1; i <= 1; i += 1) {
        const x = i * (9 + t * 8);
        const y = MUZZLE_Y - 2 - t * 9 + Math.abs(i) * 6;
        ctx.moveTo(x, y - 8);
        ctx.lineTo(x + 4, y);
        ctx.lineTo(x, y + 4);
        ctx.lineTo(x - 4, y);
        ctx.closePath();
      }
      ctx.fill();
    },
  },
  aura: {
    // 應援塔不開火（recoilMs 永遠是 0），它的「在工作」由引擎的光環特效表示。
    look: "不開火；由往外擴的光環表示",
    paint: () => {},
  },
};

const RECOIL_FULL_MS = 120;

/** 開火後的短暫特效。`recoilMs` 從 120 倒數到 0。 */
export function drawMuzzle(
  ctx: CanvasRenderingContext2D,
  style: AttackStyle,
  color: string,
  recoilMs: number,
): void {
  if (recoilMs <= 0) return;
  const t = 1 - Math.min(1, recoilMs / RECOIL_FULL_MS);
  ctx.globalAlpha = 1 - t * 0.6;
  MUZZLE_ART[style].paint(ctx, color, t);
  ctx.globalAlpha = 1;
}

// === 命中 ===

/** 飛行道具飛到最後這一段時，在落點畫命中特效。 */
export const IMPACT_FROM = 0.78;

/**
 * 每種飛行道具打中時的樣子。原點在落點。
 * 沒有飛行道具的打法（藤蔓、狙擊、應援）用不到，留空。
 */
export const IMPACT_ART: Record<AttackStyle, { look: string; paint: FxPainter }> = {
  bolt: {
    look: "落點一個小小的 X 形火花",
    paint: (ctx, color, t) => {
      const reach = 4 + t * 7;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-reach, -reach);
      ctx.lineTo(reach, reach);
      ctx.moveTo(reach, -reach);
      ctx.lineTo(-reach, reach);
      ctx.stroke();
    },
  },
  syrupBlob: {
    look: "落點攤開一灘扁扁的糖漿",
    paint: (ctx, color, t) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(0, 6, 8 + t * 12, 4 + t * 3, 0, 0, Math.PI * 2);
      ctx.fill();
    },
  },
  note: {
    look: "落點一圈往外擴的紫色細環（催眠的漣漪）",
    paint: (ctx, color, t) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 8 + t * 12, 0, Math.PI * 2);
      ctx.stroke();
    },
  },
  mortar: {
    look: "落點一個實心的小爆點（大範圍的爆炸由引擎的濺射特效畫）",
    paint: (ctx, color, t) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, 6 + t * 8, 0, Math.PI * 2);
      ctx.fill();
    },
  },
  shard: {
    look: "落點往三個方向彈開的三角碎片",
    paint: (ctx, color, t) => {
      const reach = 6 + t * 12;
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < 3; i += 1) {
        const angle = -Math.PI / 2 + (i * Math.PI * 2) / 3;
        const x = Math.cos(angle) * reach;
        const y = Math.sin(angle) * reach;
        ctx.moveTo(x, y - 5);
        ctx.lineTo(x + 4, y + 3);
        ctx.lineTo(x - 4, y + 3);
        ctx.closePath();
      }
      ctx.fill();
    },
  },
  groundPulse: { look: "沒有飛行道具", paint: () => {} },
  beam: { look: "沒有飛行道具", paint: () => {} },
  aura: { look: "沒有飛行道具", paint: () => {} },
};

export function drawImpact(
  ctx: CanvasRenderingContext2D,
  projectile: Projectile,
): void {
  if (projectile.progress < IMPACT_FROM) return;
  const t = Math.min(1, (projectile.progress - IMPACT_FROM) / (1 - IMPACT_FROM));

  ctx.save();
  ctx.translate(projectile.targetX, projectile.targetY);
  ctx.globalAlpha = 0.9 - t * 0.4;
  IMPACT_ART[projectile.style].paint(ctx, projectile.color, t);
  ctx.restore();
}

// === 應援加成 ===

export const BUFF_COLOR = "#ff8fbd";

/**
 * 哪些塔正在吃應援塔的攻速加成。
 *
 * 判定跟引擎的 computeCheerBonuses 同一條規則（應援塔的實際射程內、不含自己），
 * 也同樣走 getTowerStatsAtSlot，所以糖霜池裡的應援塔圈到的範圍跟引擎一致。
 * 引擎沒有把結果放進 BattleState，所以這裡自己算——但塔的組成沒變就不重算：
 * 每幀只比對一次「有哪些塔、幾級、走哪條專精」。
 */
export type BuffTracker = {
  /** 回傳目前被應援到的塔位 id。回傳的 Set 會被重複使用，不要留著。 */
  update(state: BattleState, level: CompiledLevel): ReadonlySet<string>;
  /** 重算了幾次（測試用）。 */
  readonly recomputes: number;
};

export function createBuffTracker(): BuffTracker {
  const buffed = new Set<string>();
  const seen: {
    slotId: string;
    characterId: string;
    level: number;
    spec: LiveTower["spec"];
    reach?: number;
  }[] = [];
  let seenCount = -1;
  let seenLevel: CompiledLevel | null = null;
  let recomputes = 0;

  const unchanged = (state: BattleState, level: CompiledLevel): boolean => {
    if (seenLevel !== level || seenCount !== state.towers.length) return false;
    for (let i = 0; i < state.towers.length; i += 1) {
      const tower = state.towers[i];
      const before = seen[i];
      if (
        before.slotId !== tower.slotId ||
        before.characterId !== tower.characterId ||
        before.level !== tower.level ||
        before.reach !== tower.mastery?.reach ||
        before.spec !== tower.spec
      ) {
        return false;
      }
    }
    return true;
  };

  return {
    update(state, level) {
      if (unchanged(state, level)) return buffed;

      recomputes += 1;
      seenLevel = level;
      seenCount = state.towers.length;
      buffed.clear();

      for (let i = 0; i < state.towers.length; i += 1) {
        const tower = state.towers[i];
        const record = seen[i];
        if (record) {
          record.slotId = tower.slotId;
          record.characterId = tower.characterId;
          record.level = tower.level;
          record.spec = tower.spec;
          record.reach = tower.mastery?.reach;
        } else {
          seen[i] = {
            slotId: tower.slotId,
            characterId: tower.characterId,
            level: tower.level,
            spec: tower.spec,
            reach: tower.mastery?.reach,
          };
        }

        const pet = getCharacter(tower.characterId);
        const origin = level.slotById.get(tower.slotId);
        if (!pet || !origin) continue;

        const stats = getTowerStatsAtSlot(
          level,
          tower.slotId,
          pet,
          tower.level,
          tower.spec,
          tower.mastery,
        );
        if (stats.archetype !== "cheer") continue;

        for (let j = 0; j < state.towers.length; j += 1) {
          if (j === i) continue;
          const other = level.slotById.get(state.towers[j].slotId);
          if (!other) continue;
          const dx = other.x - origin.x;
          const dy = other.y - origin.y;
          if (dx * dx + dy * dy <= stats.range * stats.range) {
            buffed.add(state.towers[j].slotId);
          }
        }
      }

      return buffed;
    },

    get recomputes() {
      return recomputes;
    },
  };
}

/**
 * 被加成的塔：外圈一道粉紅色的環，右上角一個「雙箭頭往上」的徽章。
 * 徽章會輕輕上下跳；減少動態時固定不動。原點在塔的中心。
 */
export function drawBuffMark(
  ctx: CanvasRenderingContext2D,
  timeMs: number,
  reducedMotion: boolean,
): void {
  ctx.strokeStyle = BUFF_COLOR;
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.arc(0, 0, SLOT_RADIUS + 9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  const hop = reducedMotion ? 0 : Math.sin(timeMs / 180) * 2;
  const x = SLOT_RADIUS * 0.82;
  const y = -SLOT_RADIUS * 0.82 + hop;

  ctx.fillStyle = BUFF_COLOR;
  ctx.beginPath();
  ctx.arc(x, y, 9, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x - 4, y - 0.5);
  ctx.lineTo(x, y - 4.5);
  ctx.lineTo(x + 4, y - 0.5);
  ctx.moveTo(x - 4, y + 4);
  ctx.lineTo(x, y);
  ctx.lineTo(x + 4, y + 4);
  ctx.stroke();
}
