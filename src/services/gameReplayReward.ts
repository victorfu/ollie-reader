// ============ 單字大冒險：重玩已通關關卡的代幣規則 ============
//
// 已通關的關卡可以無限重玩。若每次都發全額，一輪第一關全對就是 75 代幣
// （英文模式 150），比一次扭蛋（50）還多，等於鼓勵狂刷最簡單的關卡。
// 重玩仍然值得（經驗值全額，第一章的等級門檻本來就需要重玩），只是代幣打折。
//
// 傳進來的數字都已經乘過英文模式倍率，所以英文模式的加成照樣疊在折扣上。

/** 重玩時，答題累積的代幣打幾折 */
export const REPLAY_ANSWER_TOKEN_MULTIPLIER = 0.5;
/** 重玩時，過關代幣（公式值或關卡的 rewardCoins）打幾折 */
export const REPLAY_CLEAR_TOKEN_MULTIPLIER = 0.25;
/** 重玩過關至少給這麼多過關代幣（原本就沒有過關代幣時不補） */
export const REPLAY_CLEAR_TOKEN_MINIMUM = 1;

/** 重玩時實際入帳的答題代幣（無條件捨去） */
export function replayAnswerTokens(answerTokens: number): number {
  return Math.floor(answerTokens * REPLAY_ANSWER_TOKEN_MULTIPLIER);
}

/** 重玩時實際入帳的過關代幣（無條件捨去，最少 REPLAY_CLEAR_TOKEN_MINIMUM） */
export function replayClearTokens(clearTokens: number): number {
  if (clearTokens <= 0) return 0;
  return Math.max(
    REPLAY_CLEAR_TOKEN_MINIMUM,
    Math.floor(clearTokens * REPLAY_CLEAR_TOKEN_MULTIPLIER),
  );
}

/**
 * 一輪結束實際入帳的代幣。
 * answerTokens = 答題累積、clearTokens = 過關代幣（落敗為 0）。
 * 首次通關原封不動；重玩依上面的倍率打折。
 */
export function adventureTokenReward({
  answerTokens,
  clearTokens,
  isReplay,
}: {
  answerTokens: number;
  clearTokens: number;
  isReplay: boolean;
}): number {
  if (!isReplay) return answerTokens + clearTokens;
  return replayAnswerTokens(answerTokens) + replayClearTokens(clearTokens);
}
