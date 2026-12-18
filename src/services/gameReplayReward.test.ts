import { describe, expect, it } from "vitest";
import {
  REPLAY_ANSWER_TOKEN_MULTIPLIER,
  REPLAY_CLEAR_TOKEN_MINIMUM,
  REPLAY_CLEAR_TOKEN_MULTIPLIER,
  adventureTokenReward,
  replayAnswerTokens,
  replayClearTokens,
} from "./gameReplayReward";

describe("replay reward rules", () => {
  it("names the multipliers", () => {
    expect(REPLAY_ANSWER_TOKEN_MULTIPLIER).toBe(0.5);
    expect(REPLAY_CLEAR_TOKEN_MULTIPLIER).toBe(0.25);
    expect(REPLAY_CLEAR_TOKEN_MINIMUM).toBe(1);
  });

  it("halves answer tokens, rounding down", () => {
    expect(replayAnswerTokens(55)).toBe(27);
    expect(replayAnswerTokens(0)).toBe(0);
    expect(replayAnswerTokens(1)).toBe(0);
  });

  it("pays a quarter of the clear bonus, rounding down, at least 1", () => {
    expect(replayClearTokens(20)).toBe(5);
    expect(replayClearTokens(60)).toBe(15);
    expect(replayClearTokens(30)).toBe(7);
    expect(replayClearTokens(3)).toBe(1);
    expect(replayClearTokens(1)).toBe(1);
  });

  it("pays no clear bonus when there was none to begin with", () => {
    expect(replayClearTokens(0)).toBe(0);
  });

  it("leaves a first clear untouched", () => {
    expect(
      adventureTokenReward({ answerTokens: 55, clearTokens: 20, isReplay: false }),
    ).toBe(75);
  });

  it("cuts a perfect stage-1 replay from 75 to 32 tokens", () => {
    expect(
      adventureTokenReward({ answerTokens: 55, clearTokens: 20, isReplay: true }),
    ).toBe(32);
  });

  it("keeps the English multiplier on top of a replay", () => {
    // 英文模式：每題與過關代幣都已經 ×2 才傳進來
    expect(
      adventureTokenReward({ answerTokens: 110, clearTokens: 40, isReplay: true }),
    ).toBe(65);
  });

  it("halves the answer tokens of a lost replay", () => {
    expect(
      adventureTokenReward({ answerTokens: 21, clearTokens: 0, isReplay: true }),
    ).toBe(10);
  });
});
