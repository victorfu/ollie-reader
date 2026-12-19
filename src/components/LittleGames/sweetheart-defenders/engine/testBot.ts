import { THREE_STAR_CAKE_RATIO } from "../constants";
import { DEFAULT_ROSTER_IDS } from "../data/characters";
import type { BattleState } from "../types";

export { botCommands, createBotMemory, playThrough, type BotMemory, type BotOptions } from "./squadTrial";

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
