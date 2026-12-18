import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  adventure: {} as Record<string, unknown>,
  vocabulary: {
    words: [] as unknown[],
    error: null as string | null,
    loadVocabulary: vi.fn(),
  },
}));

vi.mock("../../hooks/useAdventure", () => ({
  useAdventure: () => mocks.adventure,
}));
vi.mock("../../hooks/useVocabulary", () => ({
  useVocabulary: () => mocks.vocabulary,
}));
vi.mock("../../hooks/useSpeechState", () => ({
  useSpeechState: () => ({ speechSupported: true }),
}));
vi.mock("../../hooks/useAdventureDefLanguage", () => ({
  useAdventureDefLanguage: () => ({
    defLanguage: "zh",
    updateDefLanguage: vi.fn(),
  }),
}));
vi.mock("./AdventureHome", () => ({
  AdventureHome: () => <div data-testid="home" />,
}));
vi.mock("./StageMap", () => ({
  StageMap: (props: {
    onSelectStage: (index: number) => void;
    isBusy: boolean;
  }) => (
    <button
      data-testid="stage"
      data-busy={String(props.isBusy)}
      onClick={() => props.onSelectStage(0)}
    />
  ),
}));
vi.mock("./QuizGame", () => ({
  QuizGame: (props: { onQuit: () => void }) => (
    <button data-testid="quit" onClick={props.onQuit} />
  ),
}));
vi.mock("./BossBattle", () => ({
  BossBattle: (props: { onQuit: () => void }) => (
    <button data-testid="quit" onClick={props.onQuit} />
  ),
}));
vi.mock("./RewardModal", () => ({ RewardModal: () => null }));
vi.mock("./DailyBonusModal", () => ({
  DailyBonusModal: () => <div data-testid="daily" />,
}));

import { WordAdventure } from "./WordAdventure";
import { LanguageProvider } from "../../contexts/LanguageContext";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

let container: HTMLDivElement;
let root: Root;

const find = (testId: string) =>
  container.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

function render() {
  act(() =>
    root.render(
      <LanguageProvider>
        <WordAdventure />
      </LanguageProvider>,
    ),
  );
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperties(HTMLDialogElement.prototype, {
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute("open");
      },
    },
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute("open", "");
      },
    },
  });
  mocks.vocabulary.words = [{ id: "w1" }];
  mocks.vocabulary.error = null;
  mocks.vocabulary.loadVocabulary = vi.fn(() => Promise.resolve());
  mocks.adventure = {
    progress: { level: 1, currentStageIndex: 0 },
    isLoading: false,
    error: null,
    gameView: "map",
    setGameView: vi.fn(),
    stages: [],
    currentStage: { id: "stage-1" },
    isStageCompleted: () => false,
    isStagePlayable: () => true,
    quizState: null,
    quizTimeLimit: 60,
    defLanguageFellBack: false,
    bossState: null,
    pendingReward: null,
    pendingDailyBonus: null,
    isClaimingDailyBonus: false,
    dailyBonusError: null,
    tokenSyncError: null,
    isSettling: false,
    canRetrySettlement: false,
    startQuiz: vi.fn(() => Promise.resolve()),
    submitAnswer: vi.fn(),
    advanceQuestion: vi.fn(),
    tickTimer: vi.fn(),
    claimReward: vi.fn(),
    claimDailyBonus: vi.fn(),
    dismissDailyBonus: vi.fn(),
    retrySettlement: vi.fn(),
    clearTokenSyncError: vi.fn(),
    quitQuiz: vi.fn(),
    goHome: vi.fn(),
  };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("WordAdventure stage start", () => {
  it("does not start a stage before the word book has loaded", async () => {
    const load = deferred();
    mocks.vocabulary.loadVocabulary = vi.fn(() => load.promise);
    render();

    expect(find("stage")?.dataset.busy).toBe("true");
    act(() => find("stage")?.click());
    expect(mocks.adventure.startQuiz).not.toHaveBeenCalled();

    await act(async () => {
      load.resolve();
      await load.promise;
    });
    expect(find("stage")?.dataset.busy).toBe("false");
    act(() => find("stage")?.click());
    await settle();
    expect(mocks.adventure.startQuiz).toHaveBeenCalledTimes(1);
    expect(mocks.adventure.startQuiz).toHaveBeenCalledWith(
      0,
      mocks.vocabulary.words,
      true,
      "zh",
    );
  });

  it("starts a stage only once when it is tapped repeatedly", async () => {
    const starting = deferred();
    mocks.adventure.startQuiz = vi.fn(() => starting.promise);
    render();
    await settle();

    act(() => find("stage")?.click());
    act(() => find("stage")?.click());
    act(() => find("stage")?.click());
    expect(mocks.adventure.startQuiz).toHaveBeenCalledTimes(1);

    await act(async () => {
      starting.resolve();
      await starting.promise;
    });
    act(() => find("stage")?.click());
    expect(mocks.adventure.startQuiz).toHaveBeenCalledTimes(2);
  });

  it("marks the map busy while the hook prepares the word pool", async () => {
    mocks.adventure.isLoading = true;
    render();
    await settle();
    expect(find("stage")?.dataset.busy).toBe("true");
  });

  it("says so when the word book could not be loaded, and can retry", async () => {
    mocks.vocabulary.error = "offline";
    render();
    await settle();

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("生字本");
    act(() => alert?.querySelector("button")?.click());
    await settle();
    expect(mocks.vocabulary.loadVocabulary).toHaveBeenCalledTimes(2);
  });
});

describe("WordAdventure daily bonus", () => {
  const bonus = { eligible: true, coins: 20, streakDays: 1 };

  it.each(["home", "map"])("offers it on the %s view", (view) => {
    mocks.adventure.gameView = view;
    mocks.adventure.pendingDailyBonus = bonus;
    render();
    expect(find("daily")).not.toBeNull();
  });

  it.each(["quiz", "boss", "reward"])(
    "holds it back during the %s view",
    (view) => {
      mocks.adventure.gameView = view;
      mocks.adventure.quizState = { questions: [] };
      mocks.adventure.bossState = {};
      mocks.adventure.pendingDailyBonus = bonus;
      render();
      expect(find("daily")).toBeNull();
    },
  );
});

describe("WordAdventure quitting", () => {
  beforeEach(() => {
    mocks.adventure.gameView = "quiz";
    mocks.adventure.quizState = { questions: [] };
  });

  it("quits straight away when nothing is waiting to be saved", () => {
    render();
    act(() => find("quit")?.click());
    expect(mocks.adventure.quitQuiz).toHaveBeenCalledTimes(1);
    expect(container.querySelector("dialog[open]")).toBeNull();
  });

  it("asks first when the run's rewards have not been saved", () => {
    mocks.adventure.canRetrySettlement = true;
    mocks.adventure.tokenSyncError = "尚未完成結算";
    render();

    act(() => find("quit")?.click());
    expect(mocks.adventure.quitQuiz).not.toHaveBeenCalled();
    const dialog = container.querySelector("dialog[open]");
    expect(dialog?.textContent).toContain("獎勵還沒有存好");

    const [cancel, confirm] = [...(dialog?.querySelectorAll("button") ?? [])];
    act(() => cancel.click());
    expect(mocks.adventure.quitQuiz).not.toHaveBeenCalled();
    expect(container.querySelector("dialog[open]")).toBeNull();

    act(() => find("quit")?.click());
    act(() => confirm.click());
    expect(mocks.adventure.quitQuiz).toHaveBeenCalledTimes(1);
    expect(container.querySelector("dialog[open]")).toBeNull();
  });
});
