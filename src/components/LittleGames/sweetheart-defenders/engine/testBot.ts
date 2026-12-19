import { STEP_MS, THREE_STAR_CAKE_RATIO } from "../constants";
import { DEFAULT_ROSTER_IDS, getCharacter } from "../data/characters";
import type { BattleState, Command, LevelSpec } from "../types";
import { getPlacementCost } from "./economy";
import {
  compileLevel,
  createBattle,
  getUltimateStatus,
  stepSimulation,
  type CompiledLevel,
} from "./simulation";

/**
 * 測試用的機器人玩家。只給測試 import，遊戲本身不會用到。
 *
 * 模擬一個會做基本功的玩家：有錢就照隊伍順序輪流補塔位，塔位滿了就輪流
 * 升級，每一波都提早出發。useUltimates 開著時絕招一亮就按、大絕招集滿就放
 * ——這是「絕招用到最滿」的上限，真人只會比它慢。
 *
 * 機器人自己的進度（補到第幾格、升級輪到誰）放在 BotMemory 裡，所以可以在
 * 任何一步停下來、換一份 BattleState 再接著跑——戰鬥快照的還原測試靠這個。
 */
export type BotMemory = { placed: number; upgradeCursor: number };

export type BotOptions = {
  useUltimates: boolean;
  /** 最多放幾座塔就開始升級；預設把塔位放滿。 */
  maxTowers?: number;
};

export function createBotMemory(): BotMemory {
  return { placed: 0, upgradeCursor: 0 };
}

/** 這一步機器人要下的指令。會就地更新 memory。 */
export function botCommands(
  state: BattleState,
  level: CompiledLevel,
  squad: readonly string[],
  memory: BotMemory,
  { useUltimates, maxTowers = Infinity }: BotOptions,
): Command[] {
  const commands: Command[] = [];
  const slotIds = level.slots
    .map((slot) => slot.id)
    .slice(0, Math.max(1, maxTowers));

  if (memory.placed < slotIds.length) {
    const characterId = squad[memory.placed % squad.length];
    const pet = getCharacter(characterId)!;
    // 跟畫面同一個價錢：同一隻越放越貴。
    if (state.frosting >= getPlacementCost(state.towers, pet)) {
      commands.push({
        kind: "placeTower",
        slotId: slotIds[memory.placed],
        characterId,
      });
      memory.placed += 1;
    }
  } else if (state.towers.length > 0) {
    const tower = state.towers[memory.upgradeCursor % state.towers.length];
    memory.upgradeCursor += 1;
    if (tower.level < 4) {
      // 3 → 4 要指名專精。兩條路輪流選，模擬「玩家會選，但不特別會選」。
      commands.push({
        kind: "upgradeTower",
        slotId: tower.slotId,
        spec: memory.upgradeCursor % 2 === 0 ? "a" : "b",
      });
    }
  }

  if (useUltimates) {
    for (const characterId of squad) {
      // 跟畫面上的按鈕同一條判斷：亮著才按。
      if (getUltimateStatus(state, characterId) === "ready") {
        commands.push({ kind: "castUltimate", characterId });
      }
    }
    if (state.teamCharge >= 1 && state.enemies.length > 0) {
      commands.push({ kind: "castTeamUltimate" });
    }
  }

  if (state.phase === "prep") commands.push({ kind: "startWave" });

  return commands;
}

/** 20 分鐘的模擬時間，足夠跑完任何一張圖。 */
const MAX_STEPS = (20 * 60 * 1000) / STEP_MS;

/** 從頭把一關打完（或打到輸）。 */
export function playThrough(
  spec: LevelSpec,
  squad: readonly string[],
  options: BotOptions,
  seed = 99,
): BattleState {
  const level = compileLevel(spec);
  const state = createBattle(level, seed);
  const memory = createBotMemory();

  for (let step = 0; step < MAX_STEPS; step += 1) {
    stepSimulation(
      state,
      level,
      botCommands(state, level, squad, memory, options),
      STEP_MS,
    );
    if (state.phase === "cleared" || state.phase === "lost") break;
  }

  return state;
}

/** 六隻預設班底挑五隻的全部組合——「小孩隨便選」能選出來的所有隊伍。 */
export function everyDefaultSquad(): string[][] {
  return DEFAULT_ROSTER_IDS.map((left) =>
    DEFAULT_ROSTER_IDS.filter((id) => id !== left),
  );
}

/** 同一支隊伍換一個擺放順序：機器人照隊伍順序輪流補塔位。 */
export function rotateSquad(squad: readonly string[], by: number): string[] {
  return [...squad.slice(by), ...squad.slice(0, by)];
}

/** 守住幾塊蛋糕；沒過關算 0。 */
export function cakesKept(state: BattleState): number {
  return state.phase === "cleared" ? state.cakes : 0;
}

export function isThreeStars(state: BattleState): boolean {
  return (
    state.phase === "cleared" &&
    state.cakes >= state.maxCakes * THREE_STAR_CAKE_RATIO
  );
}
