import { THREE_STAR_CAKE_RATIO, TWO_STAR_CAKE_RATIO } from "../constants";
import { LEVELS } from "../data/levels";
import {
  starsForRun,
  type CampaignProgress,
  type CoinReward,
  type RunOutcome,
} from "../engine/progress";

/**
 * 結算畫面與路線頁要講清楚的兩件事：星數是怎麼算的、代幣到底拿到了沒。
 *
 * 規則本身在 engine/progress.ts（starsForRun、applyRunResult）與 storage.ts
 * （登入後補發）；這裡只是把同一套規則翻成畫面講得出來的形式，不另立規則。
 */

/** 留住幾塊蛋糕才有兩顆星、三顆星。跟 starsForRun 用同一組比例。 */
export function starThresholds(maxCakes: number): { two: number; three: number } {
  // 減一個極小值再進位：12 × 0.7 在浮點數裡是 8.399…，直接 ceil 沒問題，
  // 但像 10 × 0.7 會算成 7.000…01，不修的話會多要一塊。
  const cakesFor = (ratio: number) =>
    Math.max(1, Math.ceil(maxCakes * ratio - 1e-9));

  return {
    two: cakesFor(TWO_STAR_CAKE_RATIO),
    three: cakesFor(THREE_STAR_CAKE_RATIO),
  };
}

/**
 * 一份獎勵在這一場之後的狀態。
 * - earned：這一場拿到的
 * - claimed：以前就領過了
 * - missed：條件還沒達成
 * - guest：條件達成了，但沒登入，代幣要等登入才會入帳
 */
export type RewardState = "earned" | "claimed" | "missed" | "guest";

export type RunRewardSummary = {
  clear: { coins: number; state: RewardState };
  threeStars: { coins: number; state: RewardState };
  /** 訪客這一場**新**達成、等登入才入帳的代幣；有登入一律是 0 */
  guestCoinsPending: number;
};

/**
 * 這一場打完，兩份獎勵各是什麼狀態。
 *
 * progress 要傳**結算前**的進度——結算後領獎紀錄就寫進去了，再問只會全部
 * 變成「已領過」。
 */
export function describeRunReward({
  progress,
  level,
  outcome,
  isSignedIn,
}: {
  progress: CampaignProgress;
  level: { id: string; coinReward: CoinReward };
  outcome: RunOutcome;
  isSignedIn: boolean;
}): RunRewardSummary {
  const stars = starsForRun(outcome);
  const before = progress.levelStars[level.id] ?? 0;

  const stateOf = (
    claimed: boolean,
    reachedNow: boolean,
    reachedBefore: boolean,
  ): RewardState => {
    if (claimed) return "claimed";
    if (isSignedIn) return reachedNow ? "earned" : "missed";
    // 訪客的星數記在本機、代幣沒有地方放：達成過就一直是「登入後可領」。
    return reachedNow || reachedBefore ? "guest" : "missed";
  };

  const clearClaimed = progress.claimedClear.includes(level.id);
  const threeClaimed = progress.claimedThreeStars.includes(level.id);
  const newlyClear = stars > 0 && before === 0 && !clearClaimed;
  const newlyThree = stars >= 3 && before < 3 && !threeClaimed;

  return {
    clear: {
      coins: level.coinReward.clear,
      state: stateOf(clearClaimed, stars > 0, before > 0),
    },
    threeStars: {
      coins: level.coinReward.threeStars,
      state: stateOf(threeClaimed, stars >= 3, before >= 3),
    },
    guestCoinsPending: isSignedIn
      ? 0
      : (newlyClear ? level.coinReward.clear : 0) +
        (newlyThree ? level.coinReward.threeStars : 0),
  };
}

/**
 * 訪客目前有多少代幣在等登入：星數達成了、但還沒領的獎勵全部加起來。
 * 跟登入後雲端補發（storage.ts 的 syncCloudProgress）看的是同一個條件。
 */
export function pendingGuestCoins(progress: CampaignProgress): number {
  return LEVELS.reduce((total, level) => {
    const stars = progress.levelStars[level.id] ?? 0;
    const clear =
      stars > 0 && !progress.claimedClear.includes(level.id)
        ? level.coinReward.clear
        : 0;
    const threeStars =
      stars >= 3 && !progress.claimedThreeStars.includes(level.id)
        ? level.coinReward.threeStars
        : 0;
    return total + clear + threeStars;
  }, 0);
}
