import { advanceEncounter, checkCaster, createEncounter, activateDevice } from "./encounter";
import { CHAPTERS } from "../data/chapters";
import { captainStats } from "./captain";
import { MASTERY_COST, TRACKS } from "../data/mastery";
import { advanceSlam, escortTarget, inSlipstream, SLAM_RADIUS } from "./eliteTactics";
import { BASH_RADIUS, BASH_COOLDOWN_MS, BASH_MULTIPLIER, BASH_STUN_MS, choosePatrolAttack, advancePatrol, createPatrol, inOvenRange, OVEN, OVEN_RADIUS, rallyAt, titanPhase } from "./patrol";
import { FIRST_PREP_MS, HEIGHT, MAX_CAKES, PREP_MS, WIDTH } from "../constants";
import {
  ARCHETYPE_BY_ELEMENT,
  BOSS_STUN_DURATION_RATIO,
  BOSS_STUN_IMMUNITY_MS,
  ELEMENT_COLOR,
  SLOW_DURATION_MS,
  STUN_DURATION_MS,
} from "../data/elements";
import { SUMMON_BOUNTY_CAP_RATIO, getEnemy } from "../data/enemies";
import { getCharacter } from "../data/characters";
import { DOT_COLOR, TRAIT_BASE } from "../data/traits";
import { planSlots } from "../data/slotPlanner";
import {
  CHARGE_PER_DAMAGE,
  CHARGE_TIME_MS,
  TEAM_CHARGE_PER_CAST,
  TEAM_ULTIMATE_BASE,
  ULTIMATE_BASE,
  duplicateWeight,
  ultimateStatusFor,
  type UltimateStatus,
} from "../data/ultimates";
import { computeDamage, getTowerStats } from "./combat";
import {
  getEarlyStartBonus,
  redeployCost,
  getPlacementCost,
  getSellRefund,
  getUpgradeCost,
} from "./economy";
import {
  compileDenPath,
  compileFlightPath,
  compilePath,
  distanceSquared,
  pointAtDistance,
  type CompiledPath,
} from "./path";
import { nextRandom } from "./rng";
import {
  DEFAULT_TARGETING_MODE,
  findEnemiesInRadius,
  findTarget,
  isTargetingMode,
  canHitFlying,
  targetingModesFor,
  usesTargeting,
  type TargetingMode,
} from "./targeting";
import { buildSpawnQueue, getEnemyHp, getWaveHpScale } from "./waves";
import type {
  AttackStyle,
  BattleState,
  Command,
  Element,
  EnemyKind,
  LevelSpec,
  LiveEnemy,
  LiveTower,
  TowerCharacter,
  TowerLevel,
  TowerSlot,
  TowerStats,
  Vec2,
} from "../types";

const PROJECTILE_SPEED: Record<AttackStyle, number> = {
  bolt: 900,
  syrupBlob: 480,
  groundPulse: 0,
  beam: 0,
  note: 380,
  mortar: 420,
  shard: 620,
  aura: 0,
};

const EFFECT_LIFE_MS = { splash: 300, pop: 350, heal: 400, steal: 600 } as const;
const BEAM_LIFE_MS = 160;
const FLASH_MS = 90;
const RECOIL_MS = 120;
/** 應援塔不攻擊，但每隔一陣子放個光環，讓玩家看得出它在工作。 */
const CHEER_PULSE_MS = 1300;

/** 糖霜池：站在裡面的塔射程加成。 */
export const SUGAR_POOL_RANGE_BONUS = 0.2;
/**
 * 烤箱口：噴火間隔與每次的傷害。
 *
 * 傷害是「第 1 波、hpScale 1」的基準值，實際會乘上 getThreatScale——
 * 跟隊伍大絕招同一條規則，不然它到後段也只是搔癢。
 */
export const OVEN_VENT_INTERVAL_MS = 6000;
export const OVEN_VENT_DAMAGE = 26;

/**
 * 不看塔數值的固定傷害（隊伍大絕招、烤箱口）要乘的倍率。
 *
 * 就是雜兵血量的那條曲線：關卡的 hpScale × 波次成長。敵人變硬多少，這些
 * 固定傷害就跟著變大多少，所以它們「打掉雜兵幾成血」在每一關每一波都一樣。
 * 刻意用雜兵而不是 Boss 的成長率——Boss 長得慢，照這條算也只會多痛一點點。
 */
export function getThreatScale(level: CompiledLevel, waveIndex: number): number {
  return (level.spec.hpScale ?? 1) * getWaveHpScale(waveIndex);
}

/**
 * 關卡的執行期形式：路徑先算好累積長度，塔位放進 Map，
 * 這樣模擬每幀就不用重算不變的東西。
 */
export type CompiledLevel = {
  spec: LevelSpec;
  paths: CompiledPath[];
  /** 飛行怪專用：直接從起點飛到終點，不繞彎 */
  flightPaths: CompiledPath[];
  /** slotPlanner 沿路排出來的實際塔位 */
  slots: TowerSlot[];
  slotById: Map<string, TowerSlot>;
  /** 站在糖霜池裡的塔位 → 射程加成比例 */
  rangeBonusBySlot: Map<string, number>;
};

export function compileLevel(spec: LevelSpec): CompiledLevel {
  const slots = planSlots(spec.paths, spec.slotPlan);
  const paths = spec.paths.map(spec.chapter || spec.id === "shop-path" ? compileDenPath : compilePath);
  const pools = (spec.zones ?? []).filter((zone) => zone.kind === "sugarPool");

  return {
    spec,
    paths,
    flightPaths: paths.map(path => compileFlightPath([
      pointAtDistance(path, path.startDistance ?? 0), path.points[path.points.length - 1],
    ])),
    slots,
    slotById: new Map(slots.map((slot) => [slot.id, slot])),
    // 「哪些塔位站在糖霜池裡」是固定的，開場算一次就好，不必每幀重算。
    rangeBonusBySlot: new Map(
      slots
        .filter((slot) =>
          pools.some(
            (pool) => Math.hypot(pool.x - slot.x, pool.y - slot.y) <= pool.radius,
          ),
        )
        .map((slot) => [slot.id, SUGAR_POOL_RANGE_BONUS]),
    ),
  };
}

/**
 * 套用塔位本身的地形加成後，這座塔在戰場上的實際數值。
 *
 * 普攻、絕招、應援範圍和畫面上的射程預覽都必須走同一條計算，否則糖霜池會
 * 出現「圈畫得一樣大、普攻打得到、絕招卻打不到」的矛盾。
 */
export function getTowerStatsAtSlot(
  level: CompiledLevel,
  slotId: string,
  pet: TowerCharacter,
  towerLevel: TowerLevel,
  spec: LiveTower["spec"] = null,
  mastery?: LiveTower["mastery"],
): TowerStats {
  const base = getTowerStats(pet, towerLevel, spec, mastery);
  const rangeBonus = level.rangeBonusBySlot.get(slotId) ?? 0;
  return rangeBonus === 0
    ? base
    : { ...base, range: base.range * (1 + rangeBonus) };
}

export function createBattle(level: CompiledLevel, seed: number): BattleState {
  return {
    ...(level.spec.captainStart && { patrol: createPatrol(level.spec.captainStart) }),
    ...(level.spec.chapter && { encounter: createEncounter(level.spec.chapter, level.paths) }),
    levelId: level.spec.id,
    timeMs: 0,
    phase: "prep",
    waveIndex: 0,
    syrupUsed: false,
    prepMs: FIRST_PREP_MS,
    frosting: level.spec.startingFrosting,
    cakes: MAX_CAKES,
    maxCakes: MAX_CAKES,
    enemies: [],
    towers: [],
    projectiles: [],
    beams: [],
    effects: [],
    spawnQueue: [],
    zoneTimers: (level.spec.zones ?? []).map(() => OVEN_VENT_INTERVAL_MS),
    ultimateCharge: {},
    teamCharge: 0,
    choirMs: 0,
    kills: 0,
    leaked: 0,
    speed: 1,
    rngState: seed >>> 0,
    nextUid: 1,
  };
}

/**
 * 把模擬往前推 dtMs 毫秒。
 *
 * 就地修改 state 並回傳它——每幀複製整個世界對 60Hz 來說太浪費。重點是這個
 * 函式是**確定性**的：同樣的 (state, commands, dtMs) 一定得到同樣的結果，不碰
 * Math.random、不碰 DOM、不碰時鐘。所以它可以在 vitest 裡跑完整場戰鬥，
 * 之後要做雙人合作時也只要把對方的指令併進 commands 就好。
 */
export function stepSimulation(
  state: BattleState,
  level: CompiledLevel,
  commands: Command[],
  dtMs: number,
): BattleState {
  for (const command of commands) {
    applyCommand(state, level, command);
  }

  // 戰術暫停仍允許佈塔、升級、售塔與施放絕招，但指令處理完就必須停住。
  // 特別提早返回，才能保證不生成敵人、不移動世界，也不讓 ready 的塔免費開火。
  if (dtMs === 0) {
    checkCaster(state);
    return state;
  }

  if (state.phase === "cleared" || state.phase === "lost") {
    advanceVisuals(state, dtMs);
    state.timeMs += dtMs;
    return state;
  }

  if (state.phase === "prep") {
    state.prepMs -= dtMs;
    if (state.prepMs <= 0) {
      beginWave(state, level, 0);
    }
  }

  if (state.phase === "wave") {
    spawnDueEnemies(state, level);
    updateEnemies(state, level, dtMs);
    updateTowers(state, level, dtMs);
    updateZones(state, level, dtMs);
    if (state.encounter && state.phase === "wave") {
      checkCaster(state);
      const caster = advanceEncounter(state, dtMs);
      if (caster) castChapterSkill(state, level, caster);
    }
    checkWaveComplete(state, level);
  }

  advanceVisuals(state, dtMs);
  state.timeMs += dtMs;
  return state;
}

// === 指令 ===

function applyCommand(
  state: BattleState,
  level: CompiledLevel,
  command: Command,
): void {
  if (state.phase === "cleared" || state.phase === "lost") return;

  switch (command.kind) {
    case "triggerDevice":
      triggerDevice(state, level);
      return;
    case "rally": {
      const patrol = state.patrol;
      if (!patrol) return;
      const destination = rallyAt(command.point);
      if (destination === null) return;
      patrol.rally = destination;
      if (state.phase === "prep") patrol.position = { ...destination };
      return;
    }
    case "oven": {
      if (!level.spec.elite || !state.patrol || state.phase !== "wave" || state.patrol.ovenUsed) return;
      const targets = state.enemies.filter(inOvenRange);
      if (!targets.length) return;
      state.patrol.ovenUsed = true;
      addEffect(state, "splash", OVEN, OVEN_RADIUS, "#ff8142");
      for (const target of targets) {
        strike(state, level, target, 90 * getThreatScale(level, state.waveIndex));
      }
      return;
    }
    case "placeTower": {
      const slot = level.slotById.get(command.slotId);
      const pet = getCharacter(command.characterId);
      if (!slot || !pet) return;
      if (state.towers.some((tower) => tower.slotId === slot.id)) return;

      const cost = getPlacementCost(state.towers, pet);
      if (state.frosting < cost) return;

      state.frosting -= cost;
      state.towers.push({
        slotId: slot.id,
        characterId: pet.id,
        level: 1,
        targeting: DEFAULT_TARGETING_MODE,
        paid: cost,
        cooldownMs: 0,
        totalDamage: 0,
        recoilMs: 0,
        comboHits: 0,
        comboTargetUid: 0,
        frenzyMs: 0,
        spec: null,
      });
      return;
    }

    case "upgradeTower": {
      const tower = state.towers.find((t) => t.slotId === command.slotId);
      const pet = tower ? getCharacter(tower.characterId) : undefined;
      if (!tower || !pet || tower.level === 4) return;

      // 3 → 4 是專精分岔，一定要指名走哪一條，而且選了就定案。
      if (tower.level === 3 && !command.spec) return;

      const cost = getUpgradeCost(pet, tower.level as 1 | 2 | 3);
      if (state.frosting < cost) return;

      state.frosting -= cost;
      tower.paid += cost;
      tower.level = (tower.level + 1) as TowerLevel;
      if (tower.level === 4) tower.spec = command.spec ?? null;
      return;
    }

    case "learn": {
      const tower = state.towers.find((t) => t.slotId === command.slotId);
      if (!tower || tower.level !== 4 || !tower.spec || !TRACKS.includes(command.track)) return;
      const ranks = tower.mastery ?? { special: 0, reach: 0 };
      const rank = ranks[command.track];
      const cost = MASTERY_COST[rank];
      if (cost === undefined || state.frosting < cost) return;
      state.frosting -= cost;
      tower.paid += cost;
      tower.mastery = { ...ranks, [command.track]: rank + 1 };
      return;
    }

    case "redeploy": {
      if (state.phase !== "prep" || command.from === command.to || !level.slotById.has(command.to)) return;
      const source = state.towers.find(t => t.slotId === command.from);
      if (!source) return;
      const other = state.towers.find(t => t.slotId === command.to);
      const cost = redeployCost(!!other);
      if (state.frosting < cost) return;
      state.frosting -= cost;
      source.slotId = command.to;
      if (other) other.slotId = command.from;
      return;
    }

    case "sellTower": {
      const index = state.towers.findIndex((t) => t.slotId === command.slotId);
      if (index === -1) return;

      state.frosting += getSellRefund(state.towers[index].paid);
      state.towers.splice(index, 1);
      return;
    }

    case "setTargeting": {
      setTowerTargeting(state, command.slotId, command.mode);
      return;
    }

    case "syrup": {
      if (!canUseSyrup(state)) return;
      for (const enemy of state.enemies) applySlow(enemy, 0.5, 3000);
      if (state.patrol?.slam) {
        addEffect(state, "heal", state.patrol.slam.center, SLAM_RADIUS, "#41cfea");
        state.patrol.slam = null;
        state.patrol.slamCooldown = 11000;
        state.patrol.response = "interrupted";
        state.patrol.responseMs = 2000;
      }
      state.syrupUsed = true;
      return;
    }

    case "startWave": {
      if (state.phase !== "prep") return;
      beginWave(state, level, getEarlyStartBonus(state.prepMs));
      return;
    }

    case "setSpeed": {
      state.speed = command.multiplier;
      return;
    }

    case "castUltimate": {
      castUltimate(state, level, command.characterId);
      return;
    }

    case "castTeamUltimate": {
      castTeamUltimate(state, level);
      return;
    }
  }
}

/**
 * 改一座塔「先打誰」。回傳有沒有改成。
 *
 * 空塔位、不認得的模式，以及沒有單一目標可選的打法（應援、藤蔓）都不動。
 */
export function setTowerTargeting(
  state: BattleState,
  slotId: string,
  mode: TargetingMode,
): boolean {
  const tower = state.towers.find((candidate) => candidate.slotId === slotId);
  const pet = tower ? getCharacter(tower.characterId) : undefined;
  if (!tower || !pet || !isTargetingMode(mode)) return false;
  const archetype = ARCHETYPE_BY_ELEMENT[pet.elements[0]];
  if (!usesTargeting(archetype)) return false;
  if (!targetingModesFor(archetype).includes(mode)) return false;

  tower.targeting = mode;
  return true;
}

export function canUseSyrup(state: BattleState): boolean {
  return state.phase === "wave" && !state.syrupUsed &&
    state.enemies.some((enemy) => !getEnemy(enemy.kind).slowImmune);
}

function beginWave(
  state: BattleState,
  level: CompiledLevel,
  earlyBonus: number,
): void {
  const wave = level.spec.waves[state.waveIndex];
  if (!wave) return;

  state.frosting += earlyBonus;
  state.prepMs = 0;
  state.phase = "wave";
  state.spawnQueue = buildSpawnQueue(wave, state.timeMs);
}

// === 敵人 ===

function pathFor(level: CompiledLevel, enemy: LiveEnemy): CompiledPath {
  const flying = getEnemy(enemy.kind).flying === true;
  const paths = flying ? level.flightPaths : level.paths;
  return paths[enemy.pathIndex] ?? paths[0];
}

/** 造一隻怪但不放進世界，由呼叫端決定何時加入（避免在迭代中改陣列）。 */
function createEnemy(
  state: BattleState,
  level: CompiledLevel,
  kind: EnemyKind,
  pathIndex: number,
  atDistance: number,
): LiveEnemy {
  const spec = getEnemy(kind);
  const hp = getEnemyHp(kind, state.waveIndex, level.spec.hpScale);
  const enemy: LiveEnemy = {
    uid: state.nextUid++,
    kind,
    hp,
    maxHp: hp,
    shieldHp: 0,
    pathIndex,
    distance: atDistance,
    remaining: 0,
    x: 0,
    y: 0,
    slows: [],
    slowMs: 0,
    slowFactor: 0,
    stunMs: 0,
    stunImmuneMs: 0,
    noReward: false,
    summonBounty: 0,
    dotDps: 0,
    dotMs: 0,
    dotColor: DOT_COLOR.toxin,
    armorShred: 0,
    nextSummonMs: spec.summon ? state.timeMs + spec.summon.everyMs : 0,
    nextShieldMs: spec.shield ? state.timeMs + spec.shield.everyMs : 0,
    flashMs: 0,
  };

  syncEnemyPosition(enemy, pathFor(level, enemy));
  return enemy;
}

function syncEnemyPosition(enemy: LiveEnemy, path: CompiledPath): void {
  enemy.distance = Math.max(path.startDistance ?? 0, enemy.distance);
  const point = pointAtDistance(path, enemy.distance);
  enemy.x = point.x;
  enemy.y = point.y;
  enemy.remaining = Math.max(0, path.totalLength - enemy.distance);
}

function spawnDueEnemies(state: BattleState, level: CompiledLevel): void {
  while (state.spawnQueue.length > 0 && state.spawnQueue[0].atMs <= state.timeMs) {
    const entry = state.spawnQueue.shift()!;
    state.enemies.push(createEnemy(state, level, entry.kind, entry.pathIndex, 0));
  }
}

function strike(state: BattleState, level: CompiledLevel, enemy: LiveEnemy, damage: number) {
  const absorbed = Math.min(enemy.shieldHp, damage);
  enemy.shieldHp -= absorbed;
  enemy.hp -= damage - absorbed;
  enemy.flashMs = 100;
  if (enemy.hp <= 0) killEnemy(state, level, enemy);
}

function updateEnemies(
  state: BattleState,
  level: CompiledLevel,
  dtMs: number,
): void {
  const dtSeconds = dtMs / 1000;
  const patrol = state.patrol;
  const captain = patrol && captainStats(state.kills);
  const blocked = patrol && captain ? advancePatrol(patrol, state.enemies, dtMs, captain.capacity) : [];
  if (patrol && captain) {
    const attack = choosePatrolAttack(patrol, state.enemies);
    if (attack) {
      patrol.cooldownMs = captain.interval;
      if (attack.kind === "bash") {
        patrol.bashMs = BASH_COOLDOWN_MS;
        addEffect(state, "splash", patrol.position, BASH_RADIUS, "#ffb128");
        for (const enemy of attack.targets) {
          applyStun(enemy, BASH_STUN_MS);
          strike(state, level, enemy, captain.damage * BASH_MULTIPLIER);
        }
      } else {
        const { target } = attack;
        addBeam(state, [{ ...patrol.position }, { x: target.x, y: target.y }], "#ffb52e", 6);
        strike(state, level, target, captain.damage);
      }
    }
  }
  const wave = level.spec.waves[state.waveIndex];
  const escort = level.spec.elite || wave.escort;
  const slipstream = level.spec.elite || wave.slipstream;
  if (escort || slipstream) {
    // 先讀取整隊移動前的位置，避免陣列順序改變協同判定。
    for (const enemy of state.enemies) {
      const ally = escort && escortTarget(enemy, state.enemies, level.paths[enemy.pathIndex]?.startDistance);
      if (ally) {
        enemy.escortSpent = true;
        ally.escortShield = Math.ceil(ally.maxHp * 0.4);
        ally.shieldHp = ally.escortShield;
        addBeam(state, [{ x: enemy.x, y: enemy.y }, { x: ally.x, y: ally.y }], "#38c8fa", 5);
        addEffect(state, "heal", ally, 45, "#61eaff");
      }
      if (slipstream) enemy.boosted = inSlipstream(enemy, state.enemies);
    }
  }
  const survivors: LiveEnemy[] = [];
  // Boss 召喚、分裂出來的小兵先擱著，等這一輪走完再加進世界，
  // 免得在迭代 state.enemies 的中途改動它。
  const arrivals: LiveEnemy[] = [];

  for (const enemy of state.enemies) {
    const spec = getEnemy(enemy.kind);

    tickSlows(enemy, dtMs);

    // 這一步開始時還在暈，就算整步都在暈——Boss 的技能倒數要跟著停。
    const stunned = enemy.stunMs > 0;
    enemy.stunMs = Math.max(0, enemy.stunMs - dtMs);
    if (spec.boss) {
      if (stunned) {
        // 剛醒來的那一刻開始算免疫期。
        if (enemy.stunMs === 0) enemy.stunImmuneMs = BOSS_STUN_IMMUNITY_MS;
      } else {
        enemy.stunImmuneMs = Math.max(0, enemy.stunImmuneMs - dtMs);
      }
    }

    // 持續傷害無視護甲——毒和火已經在身上了。
    if (enemy.dotMs > 0) {
      enemy.hp -= enemy.dotDps * dtSeconds;
      enemy.dotMs = Math.max(0, enemy.dotMs - dtMs);
      if (enemy.dotMs === 0) enemy.dotDps = 0;

      if (enemy.hp <= 0) {
        defeatEnemy(state, level, enemy, arrivals);
        continue;
      }
    }

    const speedFactor =
      enemy.stunMs > 0 ? 0 : 1 - (enemy.slowMs > 0 ? enemy.slowFactor : 0);
    const phase = level.spec.elite && enemy.kind === "cake-titan" ? titanPhase(enemy) : 1;
    if (!blocked.includes(enemy)) {
      enemy.distance += spec.speed * speedFactor * dtSeconds * (phase === 3 ? 2.4 : enemy.boosted ? 1.28 : 1);
    }

    const path = pathFor(level, enemy);
    syncEnemyPosition(enemy, path);

    if (enemy.distance >= path.totalLength) {
      if (patrol && enemy.kind === "cake-titan") patrol.slam = null;
      stealCakes(state, enemy, spec.cakeSteal);
      continue;
    }

    if (stunned) {
      // 睡著的 Boss 不會召喚也不會上盾，而且倒數整個往後延——不然一醒來就
      // 把睡著期間欠的技能一次補齊，等於沒暈過。
      enemy.nextSummonMs += dtMs;
      enemy.nextShieldMs += dtMs;
    } else {
      collectBossSummons(state, level, enemy, arrivals);
    }
    survivors.push(enemy);
  }

  state.enemies = survivors.concat(arrivals);
  if (level.spec.elite && patrol) {
    const titan = state.enemies.find((enemy) => enemy.kind === "cake-titan");
    if (titan) {
      const impact = advanceSlam(patrol, titan, dtMs);
      if (impact) {
        addEffect(state, "splash", impact.center, SLAM_RADIUS, "#ed4261");
        if (!impact.hit) {
          patrol.response = "dodged";
          patrol.responseMs = 2000;
          const from = { ...patrol.position };
          addBeam(state, [from, { x: titan.x, y: titan.y }], "#13bb99", 8);
          strike(state, level, titan, titan.maxHp * 0.03);
        }
      }
    }
  }

  if (state.cakes <= 0) {
    state.cakes = 0;
    state.phase = "lost";
  }
}

function stealCakes(state: BattleState, enemy: LiveEnemy, amount: number): void {
  if (state.cakes > 0 && amount >= state.cakes) {
    state.finalBreach = { kind: enemy.kind, pathIndex: enemy.pathIndex };
  }
  state.cakes -= amount;
  state.leaked += amount;
  addEffect(state, "steal", enemy, 26, "#ff6b8a");
}

function collectBossSummons(
  state: BattleState,
  level: CompiledLevel,
  enemy: LiveEnemy,
  into: LiveEnemy[],
): void {
  const spec = getEnemy(enemy.kind);

  if (spec.summon && state.timeMs >= enemy.nextSummonMs) {
    const enraged = level.spec.elite && enemy.kind === "cake-titan" && titanPhase(enemy) >= 2;
    enemy.nextSummonMs = state.timeMs + spec.summon.everyMs / (enraged ? 2 : 1);
    for (let index = 0; index < spec.summon.count; index += 1) {
      // 從 Boss 身後一點點冒出來，才不會整群疊在同一個座標上。
      const behind = Math.max(0, enemy.distance - 18 - index * 14);
      const minion = createEnemy(
        state,
        level,
        spec.summon.kind,
        enemy.pathIndex,
        behind,
      );
      // 小兵的賞金有上限（SUMMON_BOUNTY_CAP_RATIO）：正常打幾乎碰不到，收入跟
      // 以前一樣；但把 Boss 拖慢、養著讓牠一直生，超過的部分一毛都拿不到。
      const reward = getEnemy(minion.kind).reward;
      if (
        enemy.summonBounty + reward <=
        spec.reward * SUMMON_BOUNTY_CAP_RATIO
      ) {
        enemy.summonBounty += reward;
      } else {
        minion.noReward = true;
      }
      into.push(minion);
    }
  }

  if (spec.shield && state.timeMs >= enemy.nextShieldMs) {
    enemy.nextShieldMs = state.timeMs + spec.shield.everyMs;
    enemy.shieldHp = Math.max(enemy.shieldHp, spec.shield.amount);
  }
}

// === 塔 ===

function updateTowers(
  state: BattleState,
  level: CompiledLevel,
  dtMs: number,
): void {
  const cheerBonusBySlot = computeCheerBonuses(state, level);
  // 大合唱：全場一起加速，跟應援塔的區域加成疊加。
  state.choirMs = Math.max(0, state.choirMs - dtMs);
  const choirBonus = state.choirMs > 0 ? ULTIMATE_BASE.cheer.speedBonus : 0;

  // 時間充能以角色為單位：同一個角色放幾座塔都只算一次。
  for (const characterId of new Set(
    state.towers.map((tower) => tower.characterId),
  )) {
    chargeUltimate(state, characterId, dtMs / CHARGE_TIME_MS);
  }

  for (const tower of state.towers) {
    const pet = getCharacter(tower.characterId);
    const slot = level.slotById.get(tower.slotId);
    if (!pet || !slot) continue;

    tower.frenzyMs = Math.max(0, tower.frenzyMs - dtMs);

    // 糖霜池只加射程，不動其他數值——站進去打得更遠，但不會變強。
    const stats = getTowerStatsAtSlot(
      level,
      tower.slotId,
      pet,
      tower.level,
      tower.spec,
      tower.mastery,
    );

    if (stats.archetype === "cheer") {
      tower.cooldownMs -= dtMs;
      if (tower.cooldownMs <= 0) {
        tower.cooldownMs = CHEER_PULSE_MS;
        addEffect(state, "heal", slot, stats.range, ELEMENT_COLOR[stats.element]);
      }
      continue;
    }

    const frenzy =
      tower.frenzyMs > 0 ? ULTIMATE_BASE.rapid.speedMultiplier - 1 : 0;
    const speedMultiplier =
      1 +
      (cheerBonusBySlot.get(tower.slotId) ?? 0) +
      encoreBonus(tower, stats) +
      choirBonus +
      frenzy;
    tower.cooldownMs -= dtMs * speedMultiplier;
    if (tower.cooldownMs > 0) continue;

    if (fireTower(state, level, tower, pet, stats, slot)) {
      tower.cooldownMs = stats.cooldownMs;
      tower.recoilMs = RECOIL_MS;
    } else {
      // 沒有目標就別讓冷卻一直往負數掉，否則怪一出現會爆發式連射。
      tower.cooldownMs = 0;
      tower.comboHits = 0;
      tower.comboTargetUid = 0;
    }
  }
}

// === 絕招 ===

/**
 * 這個角色的絕招現在放不放得出去。
 *
 * castUltimate 與畫面上的絕招列共用同一條判斷（ultimateStatusFor），所以
 * 「按鈕亮著」跟「按下去真的會放」永遠一致。
 */
export function getUltimateStatus(
  state: BattleState,
  characterId: string,
): UltimateStatus {
  const pet = getCharacter(characterId);
  const onField =
    pet !== undefined &&
    state.towers.some((tower) => tower.characterId === characterId);
  if (!pet || !onField) return "notOnField";

  return ultimateStatusFor({
    archetype: ARCHETYPE_BY_ELEMENT[pet.elements[0]],
    onField,
    charge: state.ultimateCharge[characterId] ?? 0,
    hasEnemies: state.enemies.length > 0,
  });
}

/**
 * 放一個角色的絕招。
 *
 * 充能是以角色為單位算的，所以同一個角色的每一座塔都會一起發動。等級最高的
 * 那座放全額，其餘依 duplicateWeight 遞減（1、0.5、0.25…）——多放同一隻仍然
 * 有回報，但加總永遠不到兩座塔的份量。
 *
 * 放不出去就整個忽略，**而且不扣充能**：充能沒滿、角色不在場上，或是這招
 * 需要對象但場上沒有怪（小朋友最容易在波次空檔手癢亂按發光的按鈕）。
 */
function castUltimate(
  state: BattleState,
  level: CompiledLevel,
  characterId: string,
): UltimateStatus {
  const status = getUltimateStatus(state, characterId);
  if (status !== "ready") return status;

  const towers = state.towers
    .filter((tower) => tower.characterId === characterId)
    // sort 是穩定的：同等級照放下去的順序，結果是確定的。
    .sort((a, b) => b.level - a.level);

  state.ultimateCharge[characterId] = 0;
  // 放角色絕招是隊伍大絕招唯一的充能來源——按小顆的，大顆的就往前漲一格。
  state.teamCharge = Math.min(1, state.teamCharge + TEAM_CHARGE_PER_CAST);

  towers.forEach((tower, rank) => {
    const pet = getCharacter(tower.characterId);
    const slot = level.slotById.get(tower.slotId);
    if (!pet || !slot) return;

    fireUltimate(state, level, tower, pet, slot, duplicateWeight(rank));
  });

  return status;
}

function fireUltimate(
  state: BattleState,
  level: CompiledLevel,
  tower: LiveTower,
  pet: TowerCharacter,
  slot: Vec2,
  /**
   * 這座塔在同角色裡排第幾（duplicateWeight）。傷害型的招乘在傷害上，
   * 控場與加速型的招乘在持續時間上。
   */
  weight: number,
): void {
  const stats = getTowerStatsAtSlot(
    level,
    tower.slotId,
    pet,
    tower.level,
    tower.spec,
    tower.mastery,
  );
  const color = ELEMENT_COLOR[stats.element];
  const secondaryElements = pet.elements.slice(1);

  switch (stats.archetype) {
    case "rapid": {
      tower.frenzyMs = Math.max(
        tower.frenzyMs,
        ULTIMATE_BASE.rapid.durationMs * weight,
      );
      addEffect(state, "heal", slot, stats.range, color);
      return;
    }

    case "syrup": {
      const reach = stats.range * ULTIMATE_BASE.syrup.rangeMultiplier;
      addEffect(state, "splash", slot, reach, color);

      for (const enemy of findEnemiesInRadius(slot, reach, state.enemies)) {
        applySlow(
          enemy,
          ULTIMATE_BASE.syrup.slowFactor,
          ULTIMATE_BASE.syrup.durationMs * weight,
        );
      }
      return;
    }

    case "vine": {
      addEffect(state, "splash", slot, stats.range, color);
      for (const enemy of findEnemiesInRadius(slot, stats.range, state.enemies)) {
        applyDot(
          enemy,
          ULTIMATE_BASE.vine.dps * stats.traitPower * weight,
          ULTIMATE_BASE.vine.durationMs,
          DOT_COLOR.toxin,
        );
      }
      return;
    }

    case "sniper": {
      // 挑血量最高的那隻——Boss 站在場上時，玩家最想看到的就是那一發。
      const target = state.enemies.reduce<LiveEnemy | null>(
        (best, enemy) => (best === null || enemy.hp > best.hp ? enemy : best),
        null,
      );
      if (!target) return;

      addBeam(state, [slot, target], color, 9);
      hitEnemy(
        state,
        level,
        tower,
        target,
        stats,
        secondaryElements,
        ULTIMATE_BASE.sniper.damageMultiplier * weight,
        false,
      );
      return;
    }

    case "lullaby": {
      addEffect(state, "heal", slot, stats.range, color);
      for (const enemy of findEnemiesInRadius(slot, stats.range, state.enemies)) {
        applyStun(enemy, ULTIMATE_BASE.lullaby.stunMs * weight);
      }
      return;
    }

    case "burst": {
      // 五發炸在射程內平均分佈的位置，看起來像一串煙火而不是一次大爆炸。
      for (let i = 0; i < ULTIMATE_BASE.burst.blasts; i += 1) {
        const angle = (i / ULTIMATE_BASE.burst.blasts) * Math.PI * 2;
        const spot = {
          x: slot.x + Math.cos(angle) * stats.range * 0.6,
          y: slot.y + Math.sin(angle) * stats.range * 0.6,
        };
        addEffect(state, "splash", spot, stats.splashRadius * 1.4, color);

        const caught = findEnemiesInRadius(
          spot,
          stats.splashRadius * 1.4,
          state.enemies,
        );
        for (let index = caught.length - 1; index >= 0; index -= 1) {
          hitEnemy(
            state,
            level,
            tower,
            caught[index],
            stats,
            secondaryElements,
            ULTIMATE_BASE.burst.damageMultiplier * weight,
            false,
          );
        }
      }
      return;
    }

    case "cannon": {
      addEffect(state, "splash", slot, stats.range, color);
      const caught = findEnemiesInRadius(slot, stats.range, state.enemies);
      // 逆向走訪：擊殺會就地從 state.enemies 移除。
      for (let index = caught.length - 1; index >= 0; index -= 1) {
        const enemy = caught[index];
        enemy.armorShred = Math.max(
          enemy.armorShred,
          ULTIMATE_BASE.cannon.armorShred,
        );
        hitEnemy(
          state,
          level,
          tower,
          enemy,
          stats,
          secondaryElements,
          ULTIMATE_BASE.cannon.damageMultiplier * weight,
          false,
        );
      }
      return;
    }

    case "cheer": {
      state.choirMs = Math.max(state.choirMs, ULTIMATE_BASE.cheer.durationMs);
      addEffect(state, "heal", slot, stats.range * 1.6, color);
      return;
    }
  }
}

/**
 * 隊伍大絕招「甜心總動員」：上場的甜心全員衝出來，把地圖上**每一隻**怪打一遍。
 *
 * 跟角色絕招不同，這招不看塔的射程——它的賣點就是「整張地圖一起有反應」，
 * 躲在另一頭的怪也逃不掉。傷害按上場隊員數疊倍（帶滿隊、全上場就是五倍），
 * 而且跟烤箱口一樣不吃護甲與元素克制：這是全員撲上去圍毆，不是某座塔在射擊。
 *
 * 場上沒有怪時整個忽略、也不花充能——小朋友最容易在波次空檔手癢亂按，
 * 不該因此把三格量表放水流。
 */
/** 隊伍大絕招現在按下去放不放得出去；模擬與畫面（音效）共用這一條判斷。 */
export function canCastTeamUltimate(state: BattleState): boolean {
  return (
    state.teamCharge >= 1 &&
    state.enemies.length > 0 &&
    state.towers.length > 0
  );
}

function castTeamUltimate(state: BattleState, level: CompiledLevel): void {
  if (!canCastTeamUltimate(state)) return;

  const members = new Set(state.towers.map((tower) => tower.characterId));

  state.teamCharge = 0;
  const damage =
    TEAM_ULTIMATE_BASE.damagePerMember *
    members.size *
    getThreatScale(level, state.waveIndex);

  // 從地圖中心炸開一圈大光環，宣告「這是全隊的招」，不屬於任何一座塔。
  addEffect(
    state,
    "heal",
    { x: WIDTH / 2, y: HEIGHT / 2 },
    Math.hypot(WIDTH, HEIGHT) / 2,
    "#ff6f9f",
  );

  // 逆向走訪副本：擊殺會就地從 state.enemies 移除。
  const caught = [...state.enemies];
  for (let index = caught.length - 1; index >= 0; index -= 1) {
    const enemy = caught[index];
    enemy.flashMs = FLASH_MS;
    applyStun(enemy, TEAM_ULTIMATE_BASE.stunMs);
    addEffect(state, "splash", enemy, 34, "#ff6f9f");

    // 護盾照樣先擋——無視護甲不等於無視護盾，盾就是拿來吃這一下的。
    const absorbed = Math.min(enemy.shieldHp, damage);
    enemy.shieldHp -= absorbed;
    enemy.hp -= damage - absorbed;

    if (enemy.hp <= 0) killEnemy(state, level, enemy);
  }
}

/** 充能：時間一直加，打到怪加更多。滿 1 就停在 1，等玩家按。 */
function chargeUltimate(
  state: BattleState,
  characterId: string,
  amount: number,
): void {
  state.ultimateCharge[characterId] = Math.min(
    1,
    (state.ultimateCharge[characterId] ?? 0) + amount,
  );
}

/**
 * 地形區的定時效果。
 *
 * 目前只有烤箱口：每隔一段時間噴一次火，燒到圈內的敵人。地圖自己會做事，
 * 玩家就得考慮「要不要把怪逼到烤箱前面」，每張圖也才有自己的個性。
 * 糖霜池不在這裡——那是開場就算好的射程加成，不需要每幀處理。
 */
function updateZones(
  state: BattleState,
  level: CompiledLevel,
  dtMs: number,
): void {
  const zones = level.spec.zones ?? [];

  for (let index = 0; index < zones.length; index += 1) {
    const zone = zones[index];
    if (zone.kind !== "ovenVent") continue;

    state.zoneTimers[index] -= dtMs;
    if (state.zoneTimers[index] > 0) continue;

    state.zoneTimers[index] = OVEN_VENT_INTERVAL_MS;
    addEffect(state, "splash", zone, zone.radius, DOT_COLOR.scorch);
    const damage = OVEN_VENT_DAMAGE * getThreatScale(level, state.waveIndex);

    // 逆向走訪：擊殺會就地從陣列移除，正向跑會漏掉後一隻。
    const caught = findEnemiesInRadius(zone, zone.radius, state.enemies);
    for (let i = caught.length - 1; i >= 0; i -= 1) {
      const enemy = caught[i];
      // 地形傷害不吃護甲也不吃元素克制——它不是塔，只是很燙。
      enemy.flashMs = FLASH_MS;
      const absorbed = Math.min(enemy.shieldHp, damage);
      enemy.shieldHp -= absorbed;
      enemy.hp -= damage - absorbed;

      if (enemy.hp <= 0) killEnemy(state, level, enemy);
    }
  }
}

/** 連擊特性：一直打同一隻目標會越打越快。 */
function encoreBonus(tower: LiveTower, stats: TowerStats): number {
  if (stats.trait !== "encore") return 0;
  const ratio = Math.min(
    TRAIT_BASE.encore.max,
    TRAIT_BASE.encore.perHit * tower.comboHits,
  );
  return ratio * stats.traitPower;
}

/** 每座應援塔給射程內的其他塔攻速加成，效果會疊加。 */
function computeCheerBonuses(
  state: BattleState,
  level: CompiledLevel,
): Map<string, number> {
  const bonuses = new Map<string, number>();

  for (const cheerTower of state.towers) {
    const pet = getCharacter(cheerTower.characterId);
    const origin = level.slotById.get(cheerTower.slotId);
    if (!pet || !origin) continue;

    const stats = getTowerStatsAtSlot(
      level,
      cheerTower.slotId,
      pet,
      cheerTower.level,
      cheerTower.spec,
      cheerTower.mastery,
    );
    if (stats.archetype !== "cheer") continue;

    const rangeSquared = stats.range * stats.range;
    for (const other of state.towers) {
      if (other.slotId === cheerTower.slotId) continue;
      const target = level.slotById.get(other.slotId);
      if (!target) continue;
      if (distanceSquared(origin, target) > rangeSquared) continue;

      bonuses.set(other.slotId, (bonuses.get(other.slotId) ?? 0) + stats.cheerBonus);
    }
  }

  return bonuses;
}

function fireTower(
  state: BattleState,
  level: CompiledLevel,
  tower: LiveTower,
  pet: TowerCharacter,
  stats: TowerStats,
  slot: Vec2,
): boolean {
  const secondaryElements = pet.elements.slice(1);
  const color = ELEMENT_COLOR[stats.element];

  // 藤蔓是「腳邊灑範圍傷害」，射程本身就是攻擊範圍，不用挑單一目標。
  if (stats.archetype === "vine") {
    const inRange = findEnemiesInRadius(slot, stats.range, state.enemies);
    if (inRange.length === 0) return false;

    // 範圍傷害不能讓連擊按敵人數暴增；每次 pulse 只挑路上最前面的怪當主要目標。
    const primary = findTarget(slot, stats.range, state.enemies)!;
    trackCombo(tower, primary);

    for (const enemy of inRange) {
      hitEnemy(state, level, tower, enemy, stats, secondaryElements, 1);
    }
    applyVineTrait(
      state,
      level,
      tower,
      stats,
      secondaryElements,
      inRange,
      primary,
      slot,
      color,
    );
    addEffect(state, "splash", slot, stats.range, color);
    return true;
  }

  const target = findTarget(
    slot,
    stats.range,
    state.enemies,
    tower.targeting,
    canHitFlying(stats.archetype),
  );
  if (!target) return false;

  // 連擊特性要知道有沒有換目標。
  trackCombo(tower, target);
  tower.shotAngle = Math.atan2(target.y - slot.y, target.x - slot.x);

  if (stats.attackStyle === "beam") {
    addBeam(state, [{ ...slot }, { x: target.x, y: target.y }], color, 3.5);
  } else {
    spawnProjectile(state, slot, target, color, stats.attackStyle);
  }

  hitEnemy(state, level, tower, target, stats, secondaryElements, 1);

  if (stats.splashRadius > 0) {
    for (const enemy of findEnemiesInRadius(target, stats.splashRadius, state.enemies)) {
      if (enemy.uid === target.uid) continue;
      hitEnemy(state, level, tower, enemy, stats, secondaryElements, 1);
    }
    addEffect(state, "splash", target, stats.splashRadius, color);
  }

  if (stats.slowFactor > 0) {
    applySlow(target, stats.slowFactor, SLOW_DURATION_MS);
  }

  if (stats.stunChance > 0 && nextRandom(state) < stats.stunChance) {
    applyStun(target, STUN_DURATION_MS);
  }

  applyTrait(state, level, tower, stats, secondaryElements, target, slot, color);

  // 「散射」「貫穿」這類專精：同一次開火多打幾隻，效果比照主要目標。
  if (stats.extraTargets > 0) {
    fireAtExtraTargets(
      state,
      level,
      tower,
      stats,
      secondaryElements,
      target,
      slot,
      color,
    );
  }

  return true;
}

/** 每次開火只沿著一個穩定的主要目標累積連擊，不因濺射／範圍目標數放大。 */
function trackCombo(tower: LiveTower, target: LiveEnemy): void {
  if (target.uid === tower.comboTargetUid) {
    tower.comboHits += 1;
  } else {
    tower.comboTargetUid = target.uid;
    tower.comboHits = 1;
  }
}

/**
 * 藤蔓 pulse 的特性觸發規則。
 *
 * - 冰霜、恍神、灼燒、碎甲是命中狀態：範圍內每隻怪各觸發一次。
 * - 連鎖與毒液目前沒有藤蔓角色；若日後加入，只從主要目標觸發一次，避免範圍
 *   內每隻怪都再展開一串額外傷害或長時間 DOT，讓效果按怪物數失控。
 * - 專注／純粹已在 stats 與傷害計算生效；連擊則由 trackCombo 每 pulse 計一次。
 */
function applyVineTrait(
  state: BattleState,
  level: CompiledLevel,
  tower: LiveTower,
  stats: TowerStats,
  secondaryElements: Element[],
  targets: LiveEnemy[],
  primary: LiveEnemy,
  origin: Vec2,
  color: string,
): void {
  switch (stats.trait) {
    case "chill":
    case "daze":
    case "scorch":
    case "shred":
      for (const target of targets) {
        applyTrait(
          state,
          level,
          tower,
          stats,
          secondaryElements,
          target,
          origin,
          color,
        );
      }
      return;

    case "chain":
    case "toxin":
      applyTrait(
        state,
        level,
        tower,
        stats,
        secondaryElements,
        primary,
        origin,
        color,
      );
      return;

    case "pure":
    case "focus":
    case "encore":
      return;
  }
}

/**
 * 專精帶來的額外目標。
 *
 * 挑射程內「離主要目標最近」的幾隻，畫面上才看得出是同一次掃射，而不是塔
 * 隨機亂打。連擊的計數只跟著主要目標走，所以這裡不碰 comboHits。
 */
function fireAtExtraTargets(
  state: BattleState,
  level: CompiledLevel,
  tower: LiveTower,
  stats: TowerStats,
  secondaryElements: Element[],
  primary: LiveEnemy,
  slot: Vec2,
  color: string,
): void {
  const others = findEnemiesInRadius(slot, stats.range, state.enemies)
    .filter((enemy) => enemy.uid !== primary.uid)
    .sort((a, b) => distanceSquared(primary, a) - distanceSquared(primary, b))
    .slice(0, stats.extraTargets);

  // 逆向走訪：打死的怪會就地從 state.enemies 移除。
  for (let index = others.length - 1; index >= 0; index -= 1) {
    const enemy = others[index];

    if (stats.attackStyle === "beam") {
      addBeam(state, [{ ...slot }, { x: enemy.x, y: enemy.y }], color, 2.5);
    } else {
      spawnProjectile(state, slot, enemy, color, stats.attackStyle);
    }

    hitEnemy(state, level, tower, enemy, stats, secondaryElements, 1);
  }
}

/**
 * 副元素帶來的額外效果。主要打法（傷害、濺射、減速、暈眩）在 fireTower 就處理
 * 完了，這裡只加特性那一層。
 */
function applyTrait(
  state: BattleState,
  level: CompiledLevel,
  tower: LiveTower,
  stats: TowerStats,
  secondaryElements: Element[],
  target: LiveEnemy,
  origin: Vec2,
  color: string,
): void {
  switch (stats.trait) {
    case "chain": {
      const jumps = Math.max(1, Math.round(TRAIT_BASE.chain.targets * stats.traitPower));
      const path: Vec2[] = [{ ...origin }, { x: target.x, y: target.y }];
      const hit = new Set<number>([target.uid]);
      let from = target;

      for (let jump = 0; jump < jumps; jump += 1) {
        const next = nearestUnhit(state, from, TRAIT_BASE.chain.range, hit);
        if (!next) break;

        hit.add(next.uid);
        path.push({ x: next.x, y: next.y });
        hitEnemy(
          state,
          level,
          tower,
          next,
          stats,
          secondaryElements,
          TRAIT_BASE.chain.damageRatio,
        );
        from = next;
      }

      if (path.length > 2) addBeam(state, path, color, 2.5);
      return;
    }

    case "chill":
      applySlow(
        target,
        Math.min(0.5, TRAIT_BASE.chill.slowFactor * stats.traitPower),
        TRAIT_BASE.chill.durationMs,
      );
      return;

    case "toxin":
      applyDot(
        target,
        TRAIT_BASE.toxin.dps * stats.traitPower,
        TRAIT_BASE.toxin.durationMs,
        DOT_COLOR.toxin,
      );
      return;

    case "daze":
      if (nextRandom(state) < TRAIT_BASE.daze.chance * stats.traitPower) {
        applyStun(target, TRAIT_BASE.daze.durationMs);
      }
      return;

    case "scorch": {
      const radius = TRAIT_BASE.scorch.radius;
      for (const enemy of findEnemiesInRadius(target, radius, state.enemies)) {
        applyDot(
          enemy,
          TRAIT_BASE.scorch.dps * stats.traitPower,
          TRAIT_BASE.scorch.durationMs,
          DOT_COLOR.scorch,
        );
      }
      addEffect(state, "splash", target, radius, DOT_COLOR.scorch);
      return;
    }

    case "shred":
      target.armorShred = Math.min(
        TRAIT_BASE.shred.max,
        target.armorShred + TRAIT_BASE.shred.perHit * stats.traitPower,
      );
      return;

    // 純粹與專注在 getTowerStats / computeDamage 就算進去了；
    // 連擊靠 tower.comboHits，在 updateTowers 影響攻速。
    case "pure":
    case "focus":
    case "encore":
      return;
  }
}

/**
 * 連鎖跳彈用：找離 from 最近、而且還沒被這串電到的敵人。
 * 必須排除已命中的，否則電流會在兩隻怪之間來回彈，同一隻被打好幾次。
 */
function nearestUnhit(
  state: BattleState,
  from: LiveEnemy,
  range: number,
  alreadyHit: Set<number>,
): LiveEnemy | null {
  let best: LiveEnemy | null = null;
  let bestDistance = Infinity;

  for (const candidate of findEnemiesInRadius(from, range, state.enemies)) {
    if (alreadyHit.has(candidate.uid)) continue;

    const d = distanceSquared(from, candidate);
    if (d < bestDistance) {
      bestDistance = d;
      best = candidate;
    }
  }

  return best;
}

/**
 * 加一層減速。
 *
 * 每一層的強度與時間綁在一起、各自倒數，實際生效的是「還沒過期的最強那層」。
 * 以前只記「最長的時間」和「最強的比例」兩個數字，而比例要等時間歸零才重設，
 * 所以四秒的強力減速只要旁邊有塔一直補弱減速，就會以全額強度無限延續。
 * 跟 applyDot 是同一類問題、同一個原則：一層效果的強度與時間必須來自同一個
 * 來源。
 */
function applySlow(enemy: LiveEnemy, factor: number, durationMs: number): void {
  if (getEnemy(enemy.kind).slowImmune) return;
  if (factor <= 0 || durationMs <= 0) return;

  // 已經有一層不比它弱、也不比它短，這一層就不會有任何作用。
  if (enemy.slows.some((slow) => slow.factor >= factor && slow.ms >= durationMs)) {
    return;
  }

  // 反過來，被新的這層完全蓋過的舊層可以丟掉，陣列才不會越養越長。
  enemy.slows = enemy.slows.filter(
    (slow) => slow.factor > factor || slow.ms > durationMs,
  );
  enemy.slows.push({ factor, ms: durationMs });
  syncSlow(enemy);
}

/** 每一層各自倒數，過期的拿掉。 */
function tickSlows(enemy: LiveEnemy, dtMs: number): void {
  if (enemy.slows.length === 0) return;

  for (const slow of enemy.slows) slow.ms -= dtMs;
  enemy.slows = enemy.slows.filter((slow) => slow.ms > 0);
  syncSlow(enemy);
}

/** slowFactor / slowMs 是給移動與畫面讀的推導值，一律從 slows 算出來。 */
function syncSlow(enemy: LiveEnemy): void {
  enemy.slowFactor = 0;
  enemy.slowMs = 0;
  for (const slow of enemy.slows) {
    enemy.slowFactor = Math.max(enemy.slowFactor, slow.factor);
    enemy.slowMs = Math.max(enemy.slowMs, slow.ms);
  }
}

/**
 * 讓一隻怪暈住。
 *
 * 一般的怪取較長的那個時間。Boss 有抗性：暈眩時間打折，而且還在暈、或剛醒來
 * 的免疫期內，完全暈不了——不能疊、不能延長（見 BOSS_STUN_IMMUNITY_MS）。
 */
function applyStun(enemy: LiveEnemy, durationMs: number): void {
  if (durationMs <= 0) return;

  if (getEnemy(enemy.kind).boss) {
    if (enemy.stunMs > 0 || enemy.stunImmuneMs > 0) return;
    enemy.stunMs = durationMs * BOSS_STUN_DURATION_RATIO;
    return;
  }

  enemy.stunMs = Math.max(enemy.stunMs, durationMs);
}

/** 持續傷害只留最強的一層，不疊加——不然一排毒塔會瞬間融掉 Boss。 */
function applyDot(
  enemy: LiveEnemy,
  dps: number,
  durationMs: number,
  color: string,
): void {
  if (dps > enemy.dotDps) {
    enemy.dotDps = dps;
    enemy.dotColor = color;
    // 一層 DOT 的傷害與時間必須來自同一個效果。否則短暫的強力大招會被
    // 後續弱毒無限續期，實際傷害遠超原本的大招持續時間。
    enemy.dotMs = durationMs;
  } else if (dps === enemy.dotDps) {
    // 同一強度再次命中可以正常刷新，但較弱的效果完全不能改動較強那層。
    enemy.dotMs = Math.max(enemy.dotMs, durationMs);
  }
}

function hitEnemy(
  state: BattleState,
  level: CompiledLevel,
  tower: LiveTower,
  enemy: LiveEnemy,
  stats: TowerStats,
  secondaryElements: Element[],
  damageRatio: number,
  /**
   * 這一擊算不算充能。
   *
   * 絕招自己造成的傷害不能回充自己——碎裂砲一發打全場，實測會當場把充能條
   * 灌回四成，等於大招幾乎可以連放。平常的攻擊才充能。
   */
  charges = true,
): void {
  const spec = getEnemy(enemy.kind);
  const damage =
    computeDamage({
      stats,
      secondaryElements,
      enemyElement: spec.element,
      enemyArmor: spec.armor,
      enemyArmorShred: enemy.armorShred,
      enemyFlying: spec.flying === true,
    }) * damageRatio;

  tower.totalDamage += damage;
  // 打得越兇充能越快，讓「認真在守的那隻」先拿到大招。
  if (charges) {
    chargeUltimate(
      state,
      tower.characterId,
      ((damage * CHARGE_PER_DAMAGE) / getThreatScale(level, state.waveIndex)) *
        duplicateWeight(damageRank(state, tower)),
    );
  }
  enemy.flashMs = FLASH_MS;

  // 護盾先擋，擋不完的才扣血。
  const absorbed = Math.min(enemy.shieldHp, damage);
  enemy.shieldHp -= absorbed;
  enemy.hp -= damage - absorbed;

  if (enemy.hp <= 0) {
    killEnemy(state, level, enemy);
  }
}

/**
 * 這座塔在「同一個角色的塔」裡，累積傷害排第幾（0 = 最高）。
 *
 * 傷害充能照這個名次遞減：打最兇的那座算全額，所以只放一座、或再補一座新的，
 * 都不會讓原本的充能變慢；鋪一整排同角色則只多出不到一倍。平手照放下去的
 * 順序，結果是確定的。
 */
function damageRank(state: BattleState, tower: LiveTower): number {
  let rank = 0;
  let seenSelf = false;

  for (const other of state.towers) {
    if (other === tower) {
      seenSelf = true;
      continue;
    }
    if (other.characterId !== tower.characterId) continue;
    if (
      other.totalDamage > tower.totalDamage ||
      (other.totalDamage === tower.totalDamage && !seenSelf)
    ) {
      rank += 1;
    }
  }

  return rank;
}

/** 從世界移除並結算獎勵。給塔擊殺用；持續傷害走 defeatEnemy。 */
function killEnemy(
  state: BattleState,
  level: CompiledLevel,
  enemy: LiveEnemy,
): void {
  const index = state.enemies.findIndex((candidate) => candidate.uid === enemy.uid);
  if (index === -1) return;

  state.enemies.splice(index, 1);
  defeatEnemy(state, level, enemy, state.enemies);
}

/** 獎勵、特效、分裂。呼叫端負責把 enemy 從世界拿掉。 */
function defeatEnemy(
  state: BattleState,
  level: CompiledLevel,
  enemy: LiveEnemy,
  into: LiveEnemy[],
): void {
  const spec = getEnemy(enemy.kind);
  // 超過賞金上限的召喚小兵不給糖霜（見 collectBossSummons）。擊殺數照算。
  if (!enemy.noReward) state.frosting += spec.reward;
  if (state.patrol && enemy.kind === "cake-titan") state.patrol.slam = null;
  state.kills += 1;
  if (state.patrol && captainStats(state.kills - 1).next === state.kills) {
    const center = state.patrol.position;
    addEffect(state, "heal", center, 80, "#ffbd21");
  }
  addEffect(state, "pop", enemy, spec.radius * 1.8, spec.palette.body);

  if (!spec.splitInto) return;

  for (let i = 0; i < spec.splitInto.count; i += 1) {
    const child = createEnemy(
      state,
      level,
      spec.splitInto.kind,
      enemy.pathIndex,
      Math.max(0, enemy.distance - i * 16),
    );
    // 分裂出來的小怪繼承減速，不然打破泡泡反而變成幫敵人解狀態。
    // 每一層各自複製一份——共用同一個物件的話，兩隻小怪會互相扣對方的倒數。
    child.slows = enemy.slows.map((slow) => ({ ...slow }));
    syncSlow(child);
    child.noReward = enemy.noReward;
    into.push(child);
  }
}

// === 波次進度 ===

function checkWaveComplete(state: BattleState, level: CompiledLevel): void {
  // 最後一隻怪偷走最後一塊蛋糕時，牠同時「離開了場上」也「打穿了櫃檯」。
  // 沒有這個防護的話，updateEnemies 剛判定輸掉，這裡又會把它改成通關。
  if (state.phase !== "wave") return;
  if (state.spawnQueue.length > 0 || state.enemies.length > 0) return;

  const wave = level.spec.waves[state.waveIndex];
  state.frosting += wave?.bonus ?? 0;

  // 連擊是「一直打同一隻」的獎勵，一波打完就該歸零。塔在準備階段不會 tick，
  // 不在這裡清的話會把上一波的連段帶進下一波。
  for (const tower of state.towers) {
    tower.comboHits = 0;
    tower.comboTargetUid = 0;
    delete tower.shotAngle;
  }

  const isLastWave = state.waveIndex >= level.spec.waves.length - 1;
  if (isLastWave) {
    state.phase = "cleared";
    return;
  }

  if (state.patrol) state.patrol = createPatrol(state.patrol.rally);
  if (level.spec.chapter) state.encounter = createEncounter(level.spec.chapter, level.paths);
  state.waveIndex += 1;
  state.phase = "prep";
  state.syrupUsed = false;
  state.prepMs = PREP_MS;
}

// === 純視覺 ===

function spawnProjectile(
  state: BattleState,
  from: Vec2,
  to: Vec2,
  color: string,
  style: AttackStyle,
): void {
  const speed = PROJECTILE_SPEED[style];
  if (speed === 0) return;

  const travel = Math.hypot(to.x - from.x, to.y - from.y);
  state.projectiles.push({
    uid: state.nextUid++,
    style,
    x: from.x,
    y: from.y,
    targetX: to.x,
    targetY: to.y,
    progress: 0,
    speed,
    color,
    radius: style === "shard" ? 7 : style === "mortar" ? 6 : 4,
    // 迫擊砲彈走拋物線，其餘走直線。
    arc: style === "mortar" ? travel * 0.28 : 0,
  });
}

function addBeam(
  state: BattleState,
  points: Vec2[],
  color: string,
  width: number,
): void {
  state.beams.push({
    uid: state.nextUid++,
    points,
    color,
    width,
    ageMs: 0,
    lifeMs: BEAM_LIFE_MS,
  });
}

function addEffect(
  state: BattleState,
  kind: "splash" | "pop" | "heal" | "steal",
  at: Vec2,
  radius: number,
  color: string,
): void {
  state.effects.push({
    uid: state.nextUid++,
    kind,
    x: at.x,
    y: at.y,
    radius,
    ageMs: 0,
    lifeMs: EFFECT_LIFE_MS[kind],
    color,
  });
}

/** 推進不影響勝負的東西：彈道、光束、特效、閃白、後座力。 */
function advanceVisuals(state: BattleState, dtMs: number): void {
  const dtSeconds = dtMs / 1000;

  state.projectiles = state.projectiles.filter((projectile) => {
    const travel = Math.hypot(
      projectile.targetX - projectile.x,
      projectile.targetY - projectile.y,
    );
    const step = travel === 0 ? 1 : (projectile.speed * dtSeconds) / travel;
    projectile.progress += step;
    return projectile.progress < 1;
  });

  state.beams = state.beams.filter((beam) => {
    beam.ageMs += dtMs;
    return beam.ageMs < beam.lifeMs;
  });

  state.effects = state.effects.filter((effect) => {
    effect.ageMs += dtMs;
    return effect.ageMs < effect.lifeMs;
  });

  for (const enemy of state.enemies) {
    enemy.flashMs = Math.max(0, enemy.flashMs - dtMs);
  }
  for (const tower of state.towers) {
    tower.recoilMs = Math.max(0, tower.recoilMs - dtMs);
  }
}

// 改變里程後立即同步位置，戰術暫停中也要看到正確的敵人與射程。
function shiftEnemy(level: CompiledLevel, enemy: LiveEnemy, offset: number) {
  const path = pathFor(level, enemy);
  enemy.distance = Math.max(0, Math.min(path.totalLength - 1, enemy.distance + offset));
  syncEnemyPosition(enemy, path);
}

function triggerDevice(state: BattleState, level: CompiledLevel) {
  const targets = activateDevice(state);
  const event = state.encounter;
  if (!targets || !event) return;
  const plan = CHAPTERS[event.chapter];
  for (const center of event.centers) addEffect(state, "splash", center, plan.radius, plan.color);
  const scale = getThreatScale(level, state.waveIndex);
  for (const enemy of targets) {
    const spec = getEnemy(enemy.kind);
    let damage = 12;
    switch (event.chapter) {
      case "kitchen-cross":
        damage = 55;
        break;
      case "cookie-corridor":
        enemy.armorShred = Math.max(enemy.armorShred, 0.35);
        damage = 30;
        break;
      case "parlour-hall":
        applyStun(enemy, 3200);
        break;
      case "stockroom-loop":
        damage = 25;
        break;
      case "jam-falls":
        shiftEnemy(level, enemy, -145);
        applySlow(enemy, 0.5, 3000);
        break;
      case "candy-factory":
        shiftEnemy(level, enemy, -260);
        break;
      case "chocolate-fountain":
        applyDot(enemy, 16 * scale, 4000, plan.color);
        break;
      case "honey-swirl":
        applySlow(enemy, 0.75, 6000);
        damage = spec.slowImmune ? 65 : 12;
        break;
      case "marshmallow-stairs":
        damage = spec.flying ? 45 : 25;
        break;
      case "candy-cane-pass":
        applyStun(enemy, 1500);
        damage = 42;
        break;
      case "cake-hall":
        enemy.shieldHp = 0;
        damage = 60;
        break;
    }
    strike(state, level, enemy, damage * scale);
  }
  if (event.chapter === "stockroom-loop") state.frosting += Math.min(40, targets.length * 8);
}

function castChapterSkill(state: BattleState, level: CompiledLevel, caster: LiveEnemy) {
  const chapter = level.spec.chapter;
  if (!chapter) return;
  addEffect(state, "splash", caster, 135, "#c92a66");
  const minions = state.enemies.filter((e) => !getEnemy(e.kind).boss);
  function reinforce(kind: EnemyKind, count: number) {
    for (let i = 0; i < count; i++) {
      const unit = createEnemy(state, level, kind, caster.pathIndex, Math.max(0, caster.distance - 40 * (i + 1)));
      unit.noReward = true;
      state.enemies.push(unit);
    }
  }
  switch (chapter) {
    case "kitchen-cross":
      reinforce("gumdrop", 2);
      break;
    case "cookie-corridor":
      caster.shieldHp += Math.round(caster.maxHp * 0.05);
      break;
    case "parlour-hall":
      for (const tower of state.towers) tower.cooldownMs += 700;
      break;
    case "stockroom-loop":
      reinforce("soda", 1);
      break;
    case "jam-falls":
      for (const enemy of minions) shiftEnemy(level, enemy, 85);
      break;
    case "candy-factory":
      reinforce("lollipop", 1);
      break;
    case "chocolate-fountain":
      caster.hp = Math.min(caster.maxHp, caster.hp + caster.maxHp * 0.035);
      break;
    case "honey-swirl":
      for (const enemy of minions) enemy.shieldHp += Math.round(enemy.maxHp * 0.18);
      break;
    case "marshmallow-stairs":
      reinforce("marshmallow", 3);
      break;
    case "candy-cane-pass":
      shiftEnemy(level, caster, 110);
      break;
    case "cake-hall":
      for (const enemy of state.enemies) {
        if (getEnemy(enemy.kind).boss) enemy.shieldHp += Math.round(enemy.maxHp * 0.025);
      }
      reinforce("marshmallow", 2);
      break;
  }
}
