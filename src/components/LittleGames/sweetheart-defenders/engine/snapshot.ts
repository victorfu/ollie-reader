import { MAX_RANK } from "../data/mastery";
import { createPatrol, rallyAt } from "./patrol";
import { pointAtDistance } from "./path";
import { MAX_CAKES, MAX_SQUAD_SIZE } from "../constants";
import { getCharacter } from "../data/characters";
import { SPEC_PATHS, type SpecPath } from "../data/specialisations";
import type { BattleState, LiveTower, TowerLevel, Vec2 } from "../types";
import { createBattle, type CompiledLevel } from "./simulation";
import { isTargetingMode, type TargetingMode } from "./targeting";

/**
 * 戰鬥快照：整頁重新載入後，從「這一波開打前」接回去需要的全部東西。
 *
 * 只在準備階段拍——那時場上沒有怪、沒有排隊中的生成，剩下會影響勝負的狀態
 * 就是這裡列的這些欄位。彈道、光束、特效、後座力是純畫面，不存。
 *
 * 因為模擬是確定性的（亂數狀態也在 BattleState 上），快照 → 還原 → 接著打
 * 的結果會跟一口氣打完一模一樣；snapshot.test.ts 直接驗證這件事。
 *
 * 欄位有任何增減都要把 BATTLE_SNAPSHOT_VERSION 往上加。只讀取明確支援的舊版格式。
 */
export const BATTLE_SNAPSHOT_VERSION = 5;

export type TowerSnapshot = {
  mastery?: LiveTower["mastery"];
  slotId: string;
  characterId: string;
  level: TowerLevel;
  spec: SpecPath | null;
  targeting: TargetingMode;
  /** 這座塔實際付過多少，賣掉時照這個退 */
  paid: number;
  /** 傷害名次決定絕招充能的權重，所以不是只給結算頁看的數字 */
  totalDamage: number;
  /** 塔在準備階段不倒數，冷卻與彈幕的殘餘時間會帶進下一波 */
  cooldownMs: number;
  frenzyMs: number;
};

export type BattleSnapshot = {
  elite?: true;
  rally?: number | Vec2; // 舊精英存檔用里程，新存檔用地圖座標
  version: typeof BATTLE_SNAPSHOT_VERSION;
  levelId: string;
  /** 關卡的指紋：地圖在兩次部署之間被重畫的話，舊快照就不該再套上去 */
  slotCount: number;
  waveCount: number;
  /** 這一場帶的隊伍，照選隊時的順序 */
  squadIds: string[];
  /** 即將開打的那一波（0-based） */
  waveIndex: number;
  timeMs: number;
  prepMs: number;
  frosting: number;
  cakes: number;
  maxCakes: number;
  kills: number;
  leaked: number;
  speed: 1 | 2;
  rngState: number;
  nextUid: number;
  teamCharge: number;
  choirMs: number;
  ultimateCharge: Record<string, number>;
  zoneTimers: number[];
  towers: TowerSnapshot[];
};

/**
 * 拍一張快照。只有準備階段拍得了；其他時候回 null。
 *
 * 回傳的是純 JSON 資料，跟 state 不共用任何物件。
 */
export function snapshotBattle(
  state: BattleState,
  level: CompiledLevel,
  squadIds: readonly string[],
): BattleSnapshot | null {
  if (state.phase !== "prep") return null;

  return {
    version: BATTLE_SNAPSHOT_VERSION,
    levelId: level.spec.id,
    ...(level.spec.elite && { elite: true as const }),
    slotCount: level.slots.length,
    waveCount: level.spec.waves.length,
    squadIds: [...squadIds],
    ...(state.patrol && { rally: { ...state.patrol.rally } }),
    waveIndex: state.waveIndex,
    timeMs: state.timeMs,
    prepMs: state.prepMs,
    frosting: state.frosting,
    cakes: state.cakes,
    maxCakes: state.maxCakes,
    kills: state.kills,
    leaked: state.leaked,
    speed: state.speed,
    rngState: state.rngState,
    nextUid: state.nextUid,
    teamCharge: state.teamCharge,
    choirMs: state.choirMs,
    ultimateCharge: { ...state.ultimateCharge },
    zoneTimers: [...state.zoneTimers],
    towers: state.towers.map((tower) => ({
      slotId: tower.slotId,
      characterId: tower.characterId,
      level: tower.level,
      spec: tower.spec,
      ...(tower.mastery && { mastery: { ...tower.mastery } }),
      targeting: tower.targeting,
      paid: tower.paid,
      totalDamage: tower.totalDamage,
      cooldownMs: tower.cooldownMs,
      frenzyMs: tower.frenzyMs,
    })),
  };
}

// === 讀回來的資料一律當成不可信 ===

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isAmount(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function isCount(value: unknown): value is number {
  return isAmount(value) && Number.isInteger(value);
}

function isRatio(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

function parseTower(raw: unknown): TowerSnapshot | null {
  if (!isRecord(raw)) return null;
  const { slotId, characterId, level, spec, targeting } = raw;

  if (typeof slotId !== "string" || typeof characterId !== "string") return null;
  if (level !== 1 && level !== 2 && level !== 3 && level !== 4) return null;
  // 專精跟第 4 級綁在一起：有 4 級就一定選過，沒到 4 級就一定還沒選。
  const hasSpec = SPEC_PATHS.includes(spec as SpecPath);
  if (level === 4 ? !hasSpec : spec !== null) return null;
  let mastery: TowerSnapshot["mastery"];
  if (raw.mastery !== undefined) {
    if (level !== 4 || !isRecord(raw.mastery)) return null;
    const { special, reach } = raw.mastery;
    if (!isCount(special) || !isCount(reach) || special > MAX_RANK || reach > MAX_RANK) return null;
    mastery = { special, reach };
  }
  if (!isTargetingMode(targeting)) return null;
  if (!isAmount(raw.paid) || !isAmount(raw.totalDamage)) return null;
  if (!isFiniteNumber(raw.cooldownMs) || !isAmount(raw.frenzyMs)) return null;

  return {
    slotId,
    characterId,
    level,
    ...(mastery && { mastery }),
    spec: level === 4 ? (spec as SpecPath) : null,
    targeting,
    paid: raw.paid,
    totalDamage: raw.totalDamage,
    cooldownMs: raw.cooldownMs,
    frenzyMs: raw.frenzyMs,
  };
}

/**
 * 把從儲存空間讀回來的東西驗成一份快照；任何一格不對就整份丟掉（回 null）。
 *
 * 這裡只看形狀與數值範圍，不看關卡——「這份快照套不套得上這張地圖」由
 * restoreBattle 判斷。
 */
export function parseBattleSnapshot(raw: unknown): BattleSnapshot | null {
  if (!isRecord(raw)) return null;
  // v2、v3 的精英集結點以路徑里程儲存，v4 改成地圖座標。
  if (!isCount(raw.version) || raw.version < 1 || raw.version > BATTLE_SNAPSHOT_VERSION) return null;
  // v5 起故事和精英都有騎士，不能再用集結點判定模式。
  if (raw.elite !== undefined && raw.elite !== true) return null;
  const elite = raw.version < 5 ? raw.rally !== undefined : raw.elite === true;
  if (elite && (raw.levelId !== "shop-path" || raw.rally === undefined)) return null;
  let rally: BattleSnapshot["rally"];
  if (raw.rally !== undefined) {
    if (raw.version === 1) return null;
    if (isAmount(raw.rally)) {
      if (!elite) return null;
      rally = raw.rally;
    } else {
      if (raw.version < 4 || !isRecord(raw.rally)) return null;
      const { x, y } = raw.rally;
      if (!isAmount(x) || !isAmount(y)) return null;
      const point = rallyAt({ x, y });
      if (!point || point.x !== x || point.y !== y) return null;
      rally = point;
    }
  }
  if (typeof raw.levelId !== "string") return null;

  const { squadIds, towers, ultimateCharge, zoneTimers, speed } = raw;

  if (
    !Array.isArray(squadIds) ||
    squadIds.length === 0 ||
    squadIds.length > MAX_SQUAD_SIZE ||
    !squadIds.every((id): id is string => typeof id === "string") ||
    new Set(squadIds).size !== squadIds.length
  ) {
    return null;
  }

  if (!isCount(raw.slotCount) || !isCount(raw.waveCount)) return null;
  if (!isCount(raw.waveIndex) || !isCount(raw.kills) || !isCount(raw.leaked)) {
    return null;
  }
  if (!isAmount(raw.timeMs) || !isAmount(raw.prepMs)) return null;
  if (!isAmount(raw.frosting) || !isAmount(raw.choirMs)) return null;
  // mulberry32 的狀態是 32 位元有號整數，負的也合法。
  if (!isFiniteNumber(raw.rngState) || !Number.isInteger(raw.rngState)) {
    return null;
  }
  if (!isCount(raw.nextUid)) return null;
  if (!isRatio(raw.teamCharge)) return null;
  if (speed !== 1 && speed !== 2) return null;

  // 蛋糕歸零的那一場已經輸了，不會有快照；上限也只有一種。
  if (raw.maxCakes !== MAX_CAKES) return null;
  if (!isCount(raw.cakes) || raw.cakes < 1 || raw.cakes > MAX_CAKES) return null;

  if (!isRecord(ultimateCharge)) return null;
  const charges: Record<string, number> = {};
  for (const [characterId, charge] of Object.entries(ultimateCharge)) {
    if (!isRatio(charge)) return null;
    charges[characterId] = charge;
  }

  if (!Array.isArray(zoneTimers) || !zoneTimers.every(isFiniteNumber)) {
    return null;
  }

  if (!Array.isArray(towers)) return null;
  const parsedTowers: TowerSnapshot[] = [];
  const usedSlots = new Set<string>();
  for (const rawTower of towers) {
    const tower = parseTower(rawTower);
    if (!tower || usedSlots.has(tower.slotId)) return null;
    if (tower.mastery && raw.version < 3) return null;
    usedSlots.add(tower.slotId);
    parsedTowers.push(tower);
  }

  return {
    version: BATTLE_SNAPSHOT_VERSION,
    levelId: raw.levelId,
    ...(elite && { elite: true as const }),
    slotCount: raw.slotCount,
    waveCount: raw.waveCount,
    squadIds: [...squadIds],
    ...(rally !== undefined && { rally }),
    waveIndex: raw.waveIndex,
    timeMs: raw.timeMs,
    prepMs: raw.prepMs,
    frosting: raw.frosting,
    cakes: raw.cakes,
    maxCakes: raw.maxCakes,
    kills: raw.kills,
    leaked: raw.leaked,
    speed,
    rngState: raw.rngState,
    nextUid: raw.nextUid,
    teamCharge: raw.teamCharge,
    choirMs: raw.choirMs,
    ultimateCharge: charges,
    zoneTimers: [...zoneTimers],
    towers: parsedTowers,
  };
}

/**
 * 用快照重建一份 BattleState，停在那一波的準備階段。
 *
 * 快照套不上這張地圖（不同關、地圖被重畫過、塔站在不存在的塔位、角色不在
 * 這一場的隊伍裡）就回 null，呼叫端當作沒有快照處理。
 */
export function restoreBattle(
  snapshot: BattleSnapshot,
  level: CompiledLevel,
): BattleState | null {
  if (snapshot.levelId !== level.spec.id) return null;
  if (!!level.spec.elite !== !!snapshot.elite) return null;
  if (snapshot.rally !== undefined && !level.spec.captainStart) return null;
  let destination = snapshot.rally;
  if (typeof destination === "number") {
    if (!Number.isFinite(destination) || destination < 100 || destination > level.paths[0].totalLength - 80) return null;
    destination = pointAtDistance(level.paths[0], destination);
  }
  if (destination) {
    const point = rallyAt(destination);
    if (!point || point.x !== destination.x || point.y !== destination.y) return null;
  }
  if (snapshot.slotCount !== level.slots.length) return null;
  if (snapshot.waveCount !== level.spec.waves.length) return null;
  if (snapshot.waveIndex >= level.spec.waves.length) return null;
  if (snapshot.zoneTimers.length !== (level.spec.zones ?? []).length) return null;

  if (snapshot.squadIds.some((id) => getCharacter(id) === undefined)) return null;
  const squad = new Set(snapshot.squadIds);

  const towers: LiveTower[] = [];
  for (const tower of snapshot.towers) {
    if (!level.slotById.has(tower.slotId)) return null;
    if (!squad.has(tower.characterId)) return null;

    towers.push({
      slotId: tower.slotId,
      characterId: tower.characterId,
      level: tower.level,
      spec: tower.spec,
      ...(tower.mastery && { mastery: { ...tower.mastery } }),
      targeting: tower.targeting,
      paid: tower.paid,
      cooldownMs: tower.cooldownMs,
      totalDamage: tower.totalDamage,
      recoilMs: 0,
      // 連擊在每一波打完時就歸零了（見 checkWaveComplete）。
      comboHits: 0,
      comboTargetUid: 0,
      frenzyMs: tower.frenzyMs,
    });
  }

  // 沒上場過的角色不會有充能；隊伍以外的 key 是壞資料，不帶進來。
  const ultimateCharge: Record<string, number> = {};
  for (const [characterId, charge] of Object.entries(snapshot.ultimateCharge)) {
    if (squad.has(characterId)) ultimateCharge[characterId] = charge;
  }

  return {
    ...createBattle(level, snapshot.rngState),
    ...(destination && { patrol: createPatrol(destination) }),
    timeMs: snapshot.timeMs,
    phase: "prep",
    waveIndex: snapshot.waveIndex,
    prepMs: snapshot.prepMs,
    frosting: snapshot.frosting,
    cakes: snapshot.cakes,
    maxCakes: snapshot.maxCakes,
    towers,
    zoneTimers: [...snapshot.zoneTimers],
    ultimateCharge,
    teamCharge: snapshot.teamCharge,
    choirMs: snapshot.choirMs,
    kills: snapshot.kills,
    leaked: snapshot.leaked,
    speed: snapshot.speed,
    rngState: snapshot.rngState,
    nextUid: snapshot.nextUid,
  };
}
