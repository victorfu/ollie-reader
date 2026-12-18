import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameWord } from "../services/gameService";
import type { PlayerProgress } from "../types/game";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  useAuth: vi.fn(),
  getOrCreateProgress: vi.fn(),
  fetchProgress: vi.fn(),
  saveProgressWithTokenReward: vi.fn(),
  claimDailyTokenBonus: vi.fn(),
  getDailyTokenBonusPreview: vi.fn(),
  prepareGamePool: vi.fn(),
  buildQuizQuestions: vi.fn(),
}));

const TEST_STAGES = vi.hoisted(() => [
  {
    id: "stage-a",
    name: "A",
    stageNumber: 1,
    isBoss: false,
    requiredLevel: 1,
    rewardExp: 50,
    questionCount: 5,
  },
  {
    id: "stage-b",
    name: "B",
    stageNumber: 2,
    isBoss: false,
    requiredLevel: 1,
    rewardExp: 60,
    questionCount: 1,
  },
  { id: "boss", name: "Boss", stageNumber: 3, isBoss: true,
    requiredLevel: 1, rewardExp: 100, questionCount: 20, bossHp: 15 },
  // 第七章式魔王：兩階段（HP 4 → 剩 2 進第二階段）＋護盾
  { id: "phase-boss", name: "Phase boss", stageNumber: 4, isBoss: true,
    requiredLevel: 1, rewardExp: 100, questionCount: 20, bossHp: 4,
    bossPhases: [["meaning"], ["reverse"]], bossShield: true },
]);

vi.mock("./useAuth", () => ({ useAuth: mocks.useAuth }));
vi.mock("../services/gameProgressService", () => ({
  getOrCreateProgress: mocks.getOrCreateProgress,
  fetchProgress: mocks.fetchProgress,
  saveProgressWithTokenReward: mocks.saveProgressWithTokenReward,
  claimDailyTokenBonus: mocks.claimDailyTokenBonus,
  getDailyTokenBonusPreview: mocks.getDailyTokenBonusPreview,
  isGameProgressResetConflictError: () => false,
  STAGES: TEST_STAGES,
  isStageCompleted: (stageIndex: number, currentStageIndex: number) =>
    stageIndex < currentStageIndex,
  isStagePlayable: (stageIndex: number, _level: number, current: number) =>
    stageIndex <= current,
}));
vi.mock("../services/gameService", () => ({
  prepareGamePool: mocks.prepareGamePool,
}));
vi.mock("../components/Game/quizQuestions", async (importOriginal) => ({
  holdsAfterCorrect: (
    await importOriginal<typeof import("../components/Game/quizQuestions")>()
  ).holdsAfterCorrect,
  buildQuizQuestions: mocks.buildQuizQuestions,
  isQuestionCorrect: (
    question: { correctIndex: number },
    answer: number | string,
  ) => answer === question.correctIndex,
  resolveDefLanguage: (
    _pool: GameWord[],
    preferred: "zh" | "en",
  ) => preferred,
}));

import { ACHIEVEMENTS } from "../constants/achievements";
import { useAdventure } from "./useAdventure";

type HookValue = ReturnType<typeof useAdventure>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

const initialProgress: PlayerProgress = {
  odl: "player-1",
  level: 1,
  exp: 0,
  expToNextLevel: 100,
  currentStageIndex: 2,
  totalQuizCompleted: 0,
  totalBossDefeated: 0,
  highestCombo: 0,
  resetVersion: 0,
  coins: 0,
  streakDays: 0,
  lastLoginDate: "",
  lastDailyClaimDate: "",
  createdAt: 1,
  updatedAt: 1,
};

const gameWord = (word: string): GameWord => ({
  word,
  def: `${word}-definition`,
  emoji: "✨",
});

const progressFor = (
  uid: string,
  overrides: Partial<PlayerProgress> = {},
): PlayerProgress => ({
  ...initialProgress,
  odl: uid,
  ...overrides,
});

function settlementResult(
  overrides: Partial<PlayerProgress> = {},
) {
  const progress = { ...initialProgress, ...overrides };
  return {
    tokenBalance: progress.coins,
    progress: {
      level: progress.level,
      exp: progress.exp,
      expToNextLevel: progress.expToNextLevel,
      currentStageIndex: progress.currentStageIndex,
      totalQuizCompleted: progress.totalQuizCompleted,
      highestCombo: progress.highestCombo,
      totalBossDefeated: progress.totalBossDefeated,
      resetVersion: progress.resetVersion,
      coins: progress.coins,
    },
    didLevelUp: false,
    isNewHighScore: false,
    tokensAwarded: 0,
    isReplay: false,
  };
}

describe("useAdventure run ownership and settlement", () => {
  let root: Root;
  let host: HTMLDivElement;
  let current: HookValue;
  let authUid: string | null;

  function Probe() {
    const value = useAdventure();
    useEffect(() => {
      current = value;
    }, [value]);
    return null;
  }

  async function mount() {
    await act(async () => {
      root.render(<Probe />);
    });
    expect(current.progress).toEqual(initialProgress);
  }

  async function switchAccount(uid: string | null) {
    authUid = uid;
    await act(async () => {
      root.render(<Probe />);
    });
  }

  async function start(stageIndex: number, label: string) {
    mocks.prepareGamePool.mockResolvedValueOnce([gameWord(label)]);
    await act(async () => {
      await current.startQuiz(stageIndex, []);
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    authUid = "player-1";
    mocks.useAuth.mockImplementation(() => ({
      user: authUid ? { uid: authUid } : null,
    }));
    mocks.getOrCreateProgress.mockResolvedValue(initialProgress);
    mocks.fetchProgress.mockResolvedValue(initialProgress);
    mocks.getDailyTokenBonusPreview.mockResolvedValue({
      claimDate: "2026-08-12",
      bonus: { eligible: false, coins: 0, streakDays: 0 },
    });
    mocks.buildQuizQuestions.mockImplementation(
      (
        pool: GameWord[],
        stage: { questionKinds?: string[] },
        options: { count: number; wordOffset?: number },
      ) =>
        Array.from({ length: options.count }, (_, index) => ({
          kind: stage.questionKinds?.[0] ?? "meaning",
          word: `${pool[0].word}-${index + (options.wordOffset ?? 0)}`,
          prompt: pool[0].word,
          options: ["correct", "wrong", "other", "extra"],
          correctIndex: 0,
        })),
    );
    mocks.saveProgressWithTokenReward.mockResolvedValue(settlementResult());
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("keeps the newest stage when two async starts finish out of order", async () => {
    await mount();
    const first = deferred<GameWord[]>();
    const second = deferred<GameWord[]>();
    mocks.prepareGamePool
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    let firstStart!: Promise<void>;
    let secondStart!: Promise<void>;
    act(() => {
      firstStart = current.startQuiz(0, []);
      secondStart = current.startQuiz(1, []);
    });

    const firstSignal = mocks.prepareGamePool.mock.calls[0]?.[1] as AbortSignal;
    const secondSignal = mocks.prepareGamePool.mock.calls[1]?.[1] as AbortSignal;
    expect(firstSignal.aborted).toBe(true);
    expect(secondSignal.aborted).toBe(false);

    await act(async () => {
      second.resolve([gameWord("new")]);
      await secondStart;
    });
    expect(current.currentStage?.id).toBe("stage-b");
    expect(current.quizState?.questions[0].word).toBe("new-0");

    await act(async () => {
      first.resolve([gameWord("old")]);
      await firstStart;
    });
    expect(current.currentStage?.id).toBe("stage-b");
    expect(current.quizState?.questions[0].word).toBe("new-0");
    expect(current.gameView).toBe("quiz");
  });

  it("keeps only the newest account load across an A-to-B-to-A switch", async () => {
    const oldA = deferred<PlayerProgress>();
    const oldB = deferred<PlayerProgress>();
    const newestA = progressFor("account-a", { exp: 73, coins: 19 });
    mocks.getOrCreateProgress
      .mockReturnValueOnce(oldA.promise)
      .mockReturnValueOnce(oldB.promise)
      .mockResolvedValueOnce(newestA);

    authUid = "account-a";
    await act(async () => {
      root.render(<Probe />);
    });
    expect(current.isLoading).toBe(true);
    expect(current.progress).toBeNull();

    await switchAccount("account-b");
    expect(current.isLoading).toBe(true);
    expect(current.progress).toBeNull();

    await switchAccount("account-a");
    expect(current.progress).toEqual(newestA);
    expect(current.isLoading).toBe(false);

    await act(async () => {
      oldA.resolve(progressFor("account-a", { exp: 999, coins: 999 }));
      oldB.resolve(progressFor("account-b", { exp: 555, coins: 555 }));
      await Promise.all([oldA.promise, oldB.promise]);
    });

    expect(mocks.getOrCreateProgress.mock.calls.map(([uid]) => uid)).toEqual([
      "account-a",
      "account-b",
      "account-a",
    ]);
    expect(current.progress).toEqual(newestA);
    expect(current.gameView).toBe("home");
  });

  it("cancels an old correct-answer timer when leaving and starting again", async () => {
    await mount();
    await start(0, "old");

    act(() => current.submitAnswer(0));
    act(() => current.quitQuiz());
    await start(0, "new");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });

    expect(current.quizState?.questions[0].word).toBe("new-0");
    expect(current.quizState?.currentIndex).toBe(0);
    expect(current.quizState?.isAnswered).toBe(false);
  });

  it("still auto-advances a correct meaning answer", async () => {
    await mount();
    await start(0, "word");

    act(() => current.submitAnswer(0));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });

    expect(current.quizState?.currentIndex).toBe(1);
  });

  // 句子填空答對要留時間看完整句子和翻譯，等玩家自己按「下一題」
  it("keeps a correct cloze answer on screen until the player moves on", async () => {
    mocks.buildQuizQuestions.mockImplementation(
      (pool: GameWord[], _stage: unknown, options: { count: number }) =>
        Array.from({ length: options.count }, (_, index) => ({
          kind: "cloze",
          word: `${pool[0].word}-${index}`,
          prompt: "I like _____.",
          hint: "它",
          sentence: "I like it.",
          options: ["correct", "wrong", "other", "extra"],
          correctIndex: 0,
        })),
    );
    await mount();
    await start(0, "word");

    act(() => current.submitAnswer(0));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(current.quizState?.currentIndex).toBe(0);

    act(() => current.advanceQuestion());
    expect(current.quizState?.currentIndex).toBe(1);
  });

  it("ignores an old settlement result after a new run starts", async () => {
    await mount();
    const oldSettlement = deferred<ReturnType<typeof settlementResult>>();
    mocks.saveProgressWithTokenReward.mockReturnValueOnce(
      oldSettlement.promise,
    );
    await start(1, "old");

    act(() => current.submitAnswer(0));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(current.isSettling).toBe(true);

    act(() => current.quitQuiz());
    await start(0, "new");
    await act(async () => {
      oldSettlement.resolve(
        settlementResult({
          exp: 60,
          currentStageIndex: 2,
          totalQuizCompleted: 1,
          coins: 25,
        }),
      );
      await oldSettlement.promise;
    });

    expect(current.gameView).toBe("quiz");
    expect(current.quizState?.questions[0].word).toBe("new-0");
    expect(current.progress?.exp).toBe(0);
    expect(current.pendingReward).toBeNull();
  });

  it("does not apply an account A settlement after switching to account B", async () => {
    await mount();
    const accountASettlement = deferred<ReturnType<typeof settlementResult>>();
    mocks.saveProgressWithTokenReward.mockReturnValueOnce(
      accountASettlement.promise,
    );
    await start(1, "account-a");

    act(() => current.submitAnswer(0));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(current.isSettling).toBe(true);

    const accountBProgress = progressFor("account-b", {
      exp: 41,
      coins: 8,
      totalQuizCompleted: 4,
    });
    mocks.getOrCreateProgress.mockResolvedValueOnce(accountBProgress);
    await switchAccount("account-b");

    expect(current.progress).toEqual(accountBProgress);
    expect(current.gameView).toBe("home");
    expect(current.quizState).toBeNull();
    expect(current.isSettling).toBe(false);

    await act(async () => {
      accountASettlement.resolve(
        settlementResult({
          exp: 60,
          coins: 25,
          totalQuizCompleted: 1,
        }),
      );
      await accountASettlement.promise;
    });

    expect(mocks.saveProgressWithTokenReward.mock.calls[0][0]).toBe(
      "player-1",
    );
    expect(current.progress).toEqual(accountBProgress);
    expect(current.gameView).toBe("home");
    expect(current.quizState).toBeNull();
    expect(current.pendingReward).toBeNull();
    expect(current.tokenSyncError).toBeNull();
  });

  it("does not apply an account A daily bonus after switching to account B", async () => {
    const accountABonus = deferred<{
      tokenBalance: number;
      streakDays: number;
      claimDate: string;
    }>();
    mocks.getDailyTokenBonusPreview.mockResolvedValueOnce({
      claimDate: "2026-08-12",
      bonus: { eligible: true, coins: 10, streakDays: 1 },
    });
    mocks.claimDailyTokenBonus.mockReturnValueOnce(accountABonus.promise);
    await mount();

    let claimPromise!: Promise<void>;
    act(() => {
      claimPromise = current.claimDailyBonus();
    });
    expect(current.isClaimingDailyBonus).toBe(true);

    const accountBProgress = progressFor("account-b", {
      coins: 7,
      streakDays: 3,
    });
    mocks.getOrCreateProgress.mockResolvedValueOnce(accountBProgress);
    await switchAccount("account-b");

    await act(async () => {
      accountABonus.resolve({
        tokenBalance: 999,
        streakDays: 99,
        claimDate: "2026-08-12",
      });
      await claimPromise;
    });

    expect(mocks.claimDailyTokenBonus).toHaveBeenCalledWith("player-1");
    expect(current.progress).toEqual(accountBProgress);
    expect(current.isClaimingDailyBonus).toBe(false);
    expect(current.dailyBonusError).toBeNull();
  });

  it("keeps failed progress local state unchanged and retries exactly once", async () => {
    await mount();
    const retry = deferred<ReturnType<typeof settlementResult>>();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.saveProgressWithTokenReward
      .mockRejectedValueOnce(new Error("offline"))
      .mockReturnValueOnce(retry.promise);
    await start(1, "retry");

    act(() => current.submitAnswer(0));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });

    expect(current.progress?.exp).toBe(0);
    expect(current.progress?.totalQuizCompleted).toBe(0);
    expect(current.gameView).toBe("quiz");
    expect(current.canRetrySettlement).toBe(true);

    let firstRetry!: Promise<void>;
    let duplicateRetry!: Promise<void>;
    act(() => {
      firstRetry = current.retrySettlement();
      duplicateRetry = current.retrySettlement();
    });
    expect(mocks.saveProgressWithTokenReward).toHaveBeenCalledTimes(2);

    await act(async () => {
      retry.resolve(
        settlementResult({
          exp: 60,
          expToNextLevel: 40,
          totalQuizCompleted: 1,
          coins: 32,
        }),
      );
      await Promise.all([firstRetry, duplicateRetry]);
    });

    const firstRequest = mocks.saveProgressWithTokenReward.mock.calls[0][1];
    const retryRequest = mocks.saveProgressWithTokenReward.mock.calls[1][1];
    expect(retryRequest.settlementId).toBe(firstRequest.settlementId);
    expect(mocks.saveProgressWithTokenReward.mock.calls[1][2]).toBe(
      mocks.saveProgressWithTokenReward.mock.calls[0][2],
    );
    expect(current.progress?.exp).toBe(60);
    expect(current.progress?.totalQuizCompleted).toBe(1);
    expect(current.gameView).toBe("reward");
    expect(current.canRetrySettlement).toBe(false);
  });

  it("splits the reward so the settlement can discount a replay, and shows what was credited", async () => {
    await mount();
    // 服務端判定這一關已經破過：只入帳 8（答題 7 → 3、過關 20 → 5）
    mocks.saveProgressWithTokenReward.mockResolvedValue({
      ...settlementResult({ totalQuizCompleted: 1, coins: 8 }),
      tokensAwarded: 8,
      isReplay: true,
    });
    await start(1, "replay");

    act(() => current.submitAnswer(0));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });

    const [, settlement, tokens] =
      mocks.saveProgressWithTokenReward.mock.calls[0];
    expect(tokens).toBe(27);
    expect(settlement).toEqual(
      expect.objectContaining({
        outcome: "victory",
        stageIndex: 1,
        clearTokens: 20,
      }),
    );
    expect(current.pendingReward).toEqual(
      expect.objectContaining({ coinsGained: 8, isReplay: true }),
    );
    expect(current.progress?.coins).toBe(8);
  });

  it("tells the settlement which stage was lost", async () => {
    await mount();
    await start(0, "lost");

    for (let miss = 0; miss < 3; miss++) {
      act(() => current.submitAnswer(1));
      await act(async () => {
        current.advanceQuestion();
      });
    }

    expect(mocks.saveProgressWithTokenReward).toHaveBeenCalledTimes(1);
    expect(mocks.saveProgressWithTokenReward.mock.calls[0][1]).toEqual({
      settlementId: expect.any(String),
      outcome: "defeat",
      stageIndex: 0,
    });
  });

  it("lets the player put off a daily bonus that could not be claimed", async () => {
    mocks.getDailyTokenBonusPreview.mockResolvedValueOnce({
      claimDate: "2026-08-12",
      bonus: { eligible: true, coins: 10, streakDays: 1 },
    });
    mocks.claimDailyTokenBonus.mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await mount();
    expect(current.pendingDailyBonus).not.toBeNull();

    await act(async () => {
      await current.claimDailyBonus();
    });
    expect(current.dailyBonusError).not.toBeNull();
    expect(current.pendingDailyBonus).not.toBeNull();

    act(() => current.dismissDailyBonus());

    expect(current.pendingDailyBonus).toBeNull();
    expect(current.dailyBonusError).toBeNull();
    expect(current.progress?.coins).toBe(0);
    expect(mocks.claimDailyTokenBonus).toHaveBeenCalledTimes(1);
  });

  it("settles the peak combo instead of the final combo segment", async () => {
    await mount();
    mocks.saveProgressWithTokenReward.mockResolvedValue(
      settlementResult({ totalQuizCompleted: 1, highestCombo: 3 }),
    );
    await start(0, "combo");

    for (const answer of [0, 0, 0, 1, 0]) {
      act(() => current.submitAnswer(answer));
      if (answer === 0) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1_500);
        });
      } else {
        act(() => current.advanceQuestion());
      }
    }

    expect(mocks.saveProgressWithTokenReward).toHaveBeenCalledTimes(1);
    expect(mocks.saveProgressWithTokenReward.mock.calls[0][1]).toEqual(
      expect.objectContaining({ outcome: "victory", maxCombo: 3 }),
    );
  });
  it("a mid-run reset must invalidate the old run", async () => {
    await mount();
    await start(1, "before-reset");
    mocks.fetchProgress.mockResolvedValueOnce(progressFor("player-1", {
      currentStageIndex: 0, resetVersion: 1, exp: 0, coins: 0,
    }));
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(current.progress?.resetVersion).toBe(1);
    act(() => current.submitAnswer(0));
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(mocks.saveProgressWithTokenReward).not.toHaveBeenCalled();
  });

  async function mountAtPhaseBoss() {
    const atBoss = { ...initialProgress, currentStageIndex: 3 };
    mocks.getOrCreateProgress.mockResolvedValue(atBoss);
    mocks.fetchProgress.mockResolvedValue(atBoss);
    await act(async () => {
      root.render(<Probe />);
    });
    await start(3, "phase");
  }

  async function answerAndAdvance(answer: number) {
    act(() => current.submitAnswer(answer));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    if (current.quizState?.isAnswered) act(() => current.advanceQuestion());
  }

  it("rebuilds the remaining questions when the boss enters a new phase", async () => {
    await mountAtPhaseBoss();
    // HP 4 + buffer 3 + 護盾 1
    expect(current.quizState?.questions).toHaveLength(8);
    expect(current.bossState?.phaseCount).toBe(2);

    await answerAndAdvance(0); // HP 3，仍在第一階段
    expect(current.bossState?.phase).toBe(0);
    act(() => current.submitAnswer(0)); // HP 2 → 第二階段
    expect(current.bossState?.bossHp).toBe(2);
    expect(current.bossState?.phase).toBe(1);
    const questions = current.quizState?.questions ?? [];
    expect(questions.map((q) => q.kind)).toEqual([
      "meaning",
      "meaning",
      ...Array(6).fill("reverse"),
    ]);
    // 換階段後接著用後面的字，不從頭重複
    expect(questions[2].word).toBe("phase-2");
  });

  it("raises a shield after two misses and the next right answer only breaks it", async () => {
    await mountAtPhaseBoss();
    await answerAndAdvance(1);
    expect(current.bossState?.shielded).toBe(false);
    act(() => current.submitAnswer(1));
    expect(current.bossState?.shielded).toBe(true);
    act(() => current.advanceQuestion());

    act(() => current.submitAnswer(0));
    expect(current.bossState).toMatchObject({
      bossHp: 4,
      shielded: false,
      lastHit: "shield",
    });
  });

  it("awards every combo achievement within a supported boss battle", async () => {
    await mount();
    await start(2, "boss-combo");
    for (let answer = 0; answer < 9; answer++) {
      act(() => current.submitAnswer(0));
      await act(async () => { await vi.advanceTimersByTimeAsync(1_500); });
    }
    const request = mocks.saveProgressWithTokenReward.mock.calls[0][1];
    expect(request.maxCombo).toBe(9);
    const earned = { ...initialProgress, highestCombo: request.maxCombo };
    for (const achievement of ACHIEVEMENTS.filter(item => item.id.startsWith("combo-"))) {
      expect(achievement.requirement(earned), achievement.name).toBe(true);
    }
  });
});
