import type { TowerArchetype } from "../types";

/**
 * 每種打法的絕招。
 *
 * 57 個角色不可能一人手寫一招，但「打法」只有 8 種，而打法是由主元素決定的——
 * 所以 8 招就蓋得住全部角色，而且抽到新角色時它的絕招是可以預期的（看得懂
 * 「這隻是狙擊」就知道大招會是什麼）。威力另外隨稀有度與等級縮放。
 *
 * 設計取向是「按下去很爽」而不是「算好時機」：主要玩家是小朋友，大招要看得到
 * 整片畫面有反應，而不是數字默默變好看。
 */
export type UltimateSpec = {
  nameZh: string;
  /** 一句話說明，給絕招列的提示與圖鑑用 */
  descZh: string;
};

export const ULTIMATES: Record<TowerArchetype, UltimateSpec> = {
  rapid: {
    nameZh: "彈幕",
    descZh: "三秒內打得超級快。",
  },
  syrup: {
    nameZh: "糖漿大浪",
    descZh: "整片糖漿蓋過去，怪全部變慢。",
  },
  vine: {
    nameZh: "藤蔓爆發",
    descZh: "腳邊長出藤蔓，一直扣血。",
  },
  sniper: {
    nameZh: "必中一擊",
    descZh: "對血最多的那隻打一發超痛的。",
  },
  lullaby: {
    nameZh: "全體睡著",
    descZh: "附近的怪全部睡著站在原地。",
  },
  burst: {
    nameZh: "煙火",
    descZh: "接連炸五發，炸滿整個射程。",
  },
  cannon: {
    nameZh: "碎裂砲",
    descZh: "射程內全部重擊，護甲直接碎掉。",
  },
  cheer: {
    nameZh: "大合唱",
    descZh: "六秒內全場夥伴都打得更快。",
  },
};

/** 絕招的數值。跟 TRAIT_BASE 一樣，平衡時集中改這裡。 */
export const ULTIMATE_BASE = {
  /** 彈幕：持續時間與攻速倍率 */
  rapid: { durationMs: 3000, speedMultiplier: 4 },
  /** 糖漿大浪：射程倍率、減速比例、持續時間 */
  syrup: { rangeMultiplier: 2, slowFactor: 0.5, durationMs: 4000 },
  /** 藤蔓爆發：每秒傷害與持續時間 */
  vine: { dps: 26, durationMs: 5000 },
  /** 必中一擊：傷害倍率 */
  sniper: { damageMultiplier: 8 },
  /** 全體睡著：暈眩時間 */
  lullaby: { stunMs: 2500 },
  /** 煙火：爆炸次數與每次的傷害倍率 */
  burst: { blasts: 5, damageMultiplier: 1.4 },
  /** 碎裂砲：傷害倍率與直接削掉的護甲 */
  cannon: { damageMultiplier: 3, armorShred: 0.4 },
  /** 大合唱：全場攻速加成與持續時間 */
  cheer: { speedBonus: 0.8, durationMs: 6000 },
} as const;

/**
 * 充能。
 *
 * 兩條路一起加：時間讓不造成傷害的應援塔也充得起來，傷害讓認真在打的塔充得
 * 更快。
 *
 * 時間那一條以**角色**為單位，同一個角色放幾座塔都只算一次；傷害那一條與
 * 絕招的威力則照 DUPLICATE_FALLOFF 遞減（見下）。以前兩邊都跟塔數成正比，
 * 「同一隻便宜角色鋪滿 19 個塔位」會讓絕招又快又猛（塔數的平方），一分半鐘
 * 就能三星打完最後一關。
 *
 * 數值是用機器人量出來的（engine/balance.test.ts）。原本是 26 秒 / 900 傷害：
 * 滿級的速射光靠傷害六秒就充滿，五隻角色的絕招加上每三招一次的隊伍大絕招
 * 幾乎沒有空檔，「絕招一亮就按」在第 9–12 關 30 場裡有 28–30 場一塊蛋糕都
 * 不掉。改成 50 秒 / 2400 之後，絕招一波大約能放一輪：每一支合法的預設隊伍
 * 仍然每一關都過得了，但後段不再保證滿蛋糕。再慢（60 秒 / 3000）就開始有
 * 隊伍過不了第 8 關。
 */
export const CHARGE_TIME_MS = 50_000;
export const CHARGE_PER_DAMAGE = 1 / 2400;

/**
 * 同一個角色的第 2、3、4… 座塔，在絕招上只算前一座的一半。
 *
 * 用在兩個地方：
 * - 傷害充能：這個角色傷害最高的那座塔算全額，第二名算 0.5，第三名 0.25…
 * - 絕招威力：等級最高的那座放全額，其餘依序 0.5、0.25…
 *
 * 等比數列的總和永遠小於 2，所以不管放幾座，充能速度與絕招總威力都到不了
 * 「兩座塔」的份量——多放同一隻仍然有回報（1 → 1.5 → 1.75），但鋪滿全場不再
 * 是最佳解。
 */
export const DUPLICATE_FALLOFF = 0.5;

/** rank 0 是這個角色最強的那座塔。 */
export function duplicateWeight(rank: number): number {
  return DUPLICATE_FALLOFF ** rank;
}

/**
 * 需要場上有怪才放得出去的絕招。
 *
 * 彈幕與大合唱是替自己人加速，沒有怪也不算白放（塔在準備階段不會倒數）；
 * 其餘六招都是對怪生效的，場上沒怪時按下去等於把充能丟掉。
 */
export const ULTIMATE_NEEDS_TARGETS: Record<TowerArchetype, boolean> = {
  rapid: false,
  syrup: true,
  vine: true,
  sniper: true,
  lullaby: true,
  burst: true,
  cannon: true,
  cheer: false,
};

export type UltimateStatus = "ready" | "charging" | "notOnField" | "noTargets";

/**
 * 一顆絕招鈕現在按不按得下去，按不下去是為什麼。
 *
 * 模擬層（要不要扣充能）與絕招列（按鈕亮不亮）共用這一條判斷，兩邊才不會
 * 出現「按鈕在發光，按下去卻什麼都沒發生、充能還不見了」。
 */
export function ultimateStatusFor(params: {
  archetype: TowerArchetype;
  onField: boolean;
  charge: number;
  hasEnemies: boolean;
}): UltimateStatus {
  if (!params.onField) return "notOnField";
  if (params.charge < 1) return "charging";
  if (ULTIMATE_NEEDS_TARGETS[params.archetype] && !params.hasEnemies) {
    return "noTargets";
  }
  return "ready";
}

/**
 * 隊伍大絕招「甜心總動員」。
 *
 * 角色的絕招之上再疊一層：每放一次夥伴的絕招，隊伍量表就漲一格，三格集滿
 * 按下去，上場的甜心全員衝出來把**整張地圖**的怪打一遍——不看塔的射程，
 * 躲在地圖另一頭的怪也逃不掉。
 *
 * 充能故意只走「放絕招」這一條路，不隨時間慢慢漲：小朋友要看得懂
 * 「按小顆的 → 大顆的亮起來」這條因果鏈，兩條被動量表只會變成背景雜訊。
 */
export const TEAM_ULTIMATE = {
  nameZh: "甜心總動員",
  descZh: "全隊衝出來，把地圖上每一隻怪都打一遍！放夥伴的絕招來充能。",
} as const;

export const TEAM_ULTIMATE_BASE = {
  /**
   * 每一位「上場的隊員」對每隻怪造成的傷害。全隊五人到齊就是 5 倍——
   * 「帶滿隊伍、全部放上場」要看得到回報。跟烤箱口一樣不吃護甲與元素克制：
   * 這是全員撲上去圍毆，不是某座塔在射擊。
   *
   * 這是「第 1 波、hpScale 1」的基準值，實際傷害會再乘上 simulation 的
   * getThreatScale（關卡 hpScale × 雜兵的波次血量成長）。以前是不縮放的 26
   *（滿隊固定 130）：第一關能秒掉幾乎所有東西，到後段第 10 波最弱的軟糖就
   * 有 200 多血，三格量表換來的只是搔癢。
   *
   * 改成跟著雜兵的曲線走之後基準值降到 16：滿隊 80，在每一關每一波都清得掉
   * 軟糖、棉花糖、汽水泡、幽靈（基礎血 26–60），清不掉棒棒糖（95）與巧克力
   * 壯漢（150）；最後一波的 Boss 滿隊一發只掉 5% 上下。
   */
  damagePerMember: 16,
  /** 被圍毆嚇到，全場小小定住一下。刻意遠短於「全體睡著」（2500ms），不搶戲。 */
  stunMs: 1000,
} as const;

/** 每放一次角色絕招，隊伍量表漲多少。三次集滿。 */
export const TEAM_CHARGE_PER_CAST = 1 / 3;
