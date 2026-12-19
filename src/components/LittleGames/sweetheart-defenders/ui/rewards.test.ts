import { describe, expect, it } from "vitest";
import { LEVELS } from "../data/levels";
import {
  starsForRun,
  type CampaignProgress,
  type RunOutcome,
} from "../engine/progress";
import {
  describeRunReward,
  pendingGuestCoins,
  starThresholds,
} from "./rewards";

const LEVEL = LEVELS[0];
const EMPTY: CampaignProgress = {
  levelStars: {},
  bestWave: {},
  claimedClear: [],
  claimedThreeStars: [],
};

function cleared(cakes: number, maxCakes = 12): RunOutcome {
  return { phase: "cleared", cakes, maxCakes, kills: 10, waveIndex: 4 };
}

describe("star thresholds shown on the result screen", () => {
  it("match the engine's star rule for every possible cake count", () => {
    for (const maxCakes of [10, 12, 20]) {
      const { two, three } = starThresholds(maxCakes);
      for (let cakes = 1; cakes <= maxCakes; cakes += 1) {
        const expected = cakes >= three ? 3 : cakes >= two ? 2 : 1;
        expect(starsForRun(cleared(cakes, maxCakes)), `${cakes}/${maxCakes}`).toBe(
          expected,
        );
      }
    }
  });

  it("are 12 and 9 cakes for the standard 12-cake counter", () => {
    expect(starThresholds(12)).toEqual({ two: 9, three: 12 });
  });
});

describe("what a run earned", () => {
  it("marks both rewards as earned on a first three-star clear", () => {
    const summary = describeRunReward({
      progress: EMPTY,
      level: LEVEL,
      outcome: cleared(12),
      isSignedIn: true,
    });

    expect(summary.clear).toEqual({
      coins: LEVEL.coinReward.clear,
      state: "earned",
    });
    expect(summary.threeStars).toEqual({
      coins: LEVEL.coinReward.threeStars,
      state: "earned",
    });
    expect(summary.guestCoinsPending).toBe(0);
  });

  it("separates already-claimed rewards from ones still to win", () => {
    const summary = describeRunReward({
      progress: {
        ...EMPTY,
        levelStars: { [LEVEL.id]: 1 },
        claimedClear: [LEVEL.id],
      },
      level: LEVEL,
      outcome: cleared(9),
      isSignedIn: true,
    });

    expect(summary.clear.state).toBe("claimed");
    expect(summary.threeStars.state).toBe("missed");
  });

  it("shows nothing earned for a lost run", () => {
    const summary = describeRunReward({
      progress: EMPTY,
      level: LEVEL,
      outcome: { ...cleared(0), phase: "lost" },
      isSignedIn: true,
    });

    expect(summary.clear.state).toBe("missed");
    expect(summary.threeStars.state).toBe("missed");
  });

  it("tells a guest how many coins this run put on hold", () => {
    const first = describeRunReward({
      progress: EMPTY,
      level: LEVEL,
      outcome: cleared(9),
      isSignedIn: false,
    });
    expect(first.clear.state).toBe("guest");
    expect(first.threeStars.state).toBe("missed");
    expect(first.guestCoinsPending).toBe(LEVEL.coinReward.clear);

    // 已經通關過（星數記在本機），這次補到三星：只有三星那一份是新的。
    const second = describeRunReward({
      progress: { ...EMPTY, levelStars: { [LEVEL.id]: 2 } },
      level: LEVEL,
      outcome: cleared(12),
      isSignedIn: false,
    });
    expect(second.clear.state).toBe("guest");
    expect(second.threeStars.state).toBe("guest");
    expect(second.guestCoinsPending).toBe(LEVEL.coinReward.threeStars);
  });
});

describe("coins waiting for a guest to sign in", () => {
  it("adds up every unclaimed reward the stars have already earned", () => {
    const [first, second, third] = LEVELS;
    expect(pendingGuestCoins(EMPTY)).toBe(0);
    expect(
      pendingGuestCoins({
        ...EMPTY,
        levelStars: { [first.id]: 3, [second.id]: 1, [third.id]: 3 },
        claimedClear: [third.id],
        claimedThreeStars: [third.id],
      }),
    ).toBe(
      first.coinReward.clear +
        first.coinReward.threeStars +
        second.coinReward.clear,
    );
  });
});
