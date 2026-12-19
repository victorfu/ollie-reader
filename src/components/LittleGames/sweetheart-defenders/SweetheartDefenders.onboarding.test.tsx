import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunRewardSummary } from "./ui/rewards";

/**
 * 最上層的接線：新手教學只在第一關、只教一次；訪客看得到有多少代幣在等登入；
 * 結算畫面拿到的是「結算前」的獎勵狀態。
 */

const authState = vi.hoisted(() => ({
  user: { uid: "uid-new" } as { uid: string } | null,
}));
const saveState = vi.hoisted(() => ({
  levelStars: {} as Record<string, 0 | 1 | 2 | 3>,
  claimedClear: [] as string[],
  claimedThreeStars: [] as string[],
}));
const titleState = vi.hoisted(() => ({
  levelId: "shop-path",
  props: null as null | {
    guestCoinsPending?: number;
    tutorialDone?: boolean;
    onReplayTutorial?: () => void;
  },
}));
const battleState = vi.hoisted(() => ({
  props: null as null | {
    showTutorial?: boolean;
    onTutorialDone?: () => void;
    reward?: RunRewardSummary;
    onRetry: () => void;
    onExit: () => void;
    onFinished: (outcome: {
      phase: "cleared";
      cakes: number;
      maxCakes: number;
      kills: number;
      waveIndex: number;
    }) => void;
  },
}));

vi.mock("../../../hooks/useAuth", () => ({
  useAuth: () => ({ user: authState.user }),
}));
vi.mock("./audio", () => ({
  playMusic: vi.fn(),
  playSfx: vi.fn(),
  stopMusic: vi.fn(),
}));
vi.mock("./useCampaignSave", () => ({
  useCampaignSave: () => ({
    save: {
      schemaVersion: 1,
      levelStars: saveState.levelStars,
      bestWave: {},
      claimedClear: saveState.claimedClear,
      claimedThreeStars: saveState.claimedThreeStars,
      updatedAt: 0,
    },
    status: "saved",
    isSignedIn: authState.user !== null,
    lastRecovery: null,
    recordResult: vi.fn().mockResolvedValue({ coinsEarned: 0, deferred: false }),
  }),
}));
vi.mock("./useTowerRoster", () => ({
  useTowerRoster: () => ({
    available: [],
    availableIds: [],
    ownedCount: 0,
    isSignedIn: true,
  }),
}));
vi.mock("./useAudioSettings", () => ({
  useAudioSettings: () => ({
    settings: { music: 0.4, sfx: 0.7, muted: false },
    setMuted: vi.fn(),
    setMusicVolume: vi.fn(),
    setSfxVolume: vi.fn(),
  }),
}));
vi.mock("./ui/TitleScreen", () => ({
  TitleScreen: (
    props: NonNullable<typeof titleState.props> & {
      onStart: (levelId: string) => void;
    },
  ) => {
    titleState.props = props;
    return (
      <button type="button" onClick={() => props.onStart(titleState.levelId)}>
        選擇關卡
      </button>
    );
  },
}));
vi.mock("./ui/SquadSelect", () => ({
  SquadSelect: ({ onStart }: { onStart: (ids: string[]) => void }) => (
    <button type="button" onClick={() => onStart([])}>
      開始戰鬥
    </button>
  ),
}));
vi.mock("./ui/BattleScreen", () => ({
  BattleScreen: (props: NonNullable<typeof battleState.props>) => {
    battleState.props = props;
    return <div>戰鬥中</div>;
  },
}));

import SweetheartDefenders from "./SweetheartDefenders";
import { LEVELS } from "./data/levels";
import { readTutorialDone, writeTutorialDone } from "./ui/tutorial";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  authState.user = { uid: "uid-new" };
  saveState.levelStars = {};
  saveState.claimedClear = [];
  saveState.claimedThreeStars = [];
  titleState.levelId = "shop-path";
  titleState.props = null;
  battleState.props = null;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function click(label: string) {
  const button = [...host.querySelectorAll("button")].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!button) throw new Error(`Missing ${label}`);
  act(() => button.click());
}

function enterBattle() {
  act(() => root.render(<SweetheartDefenders />));
  click("選擇關卡");
  click("開始戰鬥");
}

describe("first-battle tutorial wiring", () => {
  it("teaches a new player on level 1 and remembers once it is done", () => {
    enterBattle();
    expect(battleState.props?.showTutorial).toBe(true);

    act(() => battleState.props!.onTutorialDone!());
    expect(readTutorialDone("uid-new")).toBe(true);

    // 重試同一關：已經教過，不再出現。
    act(() => battleState.props!.onRetry());
    expect(battleState.props?.showTutorial).toBe(false);
  });

  it("does not teach on later levels", () => {
    saveState.levelStars = { "shop-path": 1 };
    titleState.levelId = "kitchen-cross";
    enterBattle();

    expect(battleState.props?.showTutorial).toBe(false);
  });

  it("lets the title screen reset it for a replay", () => {
    writeTutorialDone("uid-new", true);
    act(() => root.render(<SweetheartDefenders />));
    expect(titleState.props?.tutorialDone).toBe(true);

    act(() => titleState.props!.onReplayTutorial!());
    expect(readTutorialDone("uid-new")).toBe(false);
    expect(titleState.props?.tutorialDone).toBe(false);

    click("選擇關卡");
    click("開始戰鬥");
    expect(battleState.props?.showTutorial).toBe(true);
  });

  it("keeps guests and accounts apart", () => {
    writeTutorialDone("uid-new", true);
    authState.user = null;
    enterBattle();

    expect(battleState.props?.showTutorial).toBe(true);
  });
});

describe("guest coin wiring", () => {
  const [first, second] = LEVELS;

  it("tells the title screen how many coins are waiting for a guest", () => {
    authState.user = null;
    saveState.levelStars = { [first.id]: 3, [second.id]: 1 };
    act(() => root.render(<SweetheartDefenders />));

    expect(titleState.props?.guestCoinsPending).toBe(
      first.coinReward.clear +
        first.coinReward.threeStars +
        second.coinReward.clear,
    );
  });

  it("reports nothing waiting for a signed-in player", () => {
    saveState.levelStars = { [first.id]: 3 };
    saveState.claimedClear = [first.id];
    saveState.claimedThreeStars = [first.id];
    act(() => root.render(<SweetheartDefenders />));

    expect(titleState.props?.guestCoinsPending).toBe(0);
  });

  it("hands the result screen the reward state from before settlement", async () => {
    authState.user = null;
    enterBattle();
    expect(battleState.props?.reward).toBeUndefined();

    await act(async () => {
      battleState.props!.onFinished({
        phase: "cleared",
        cakes: 12,
        maxCakes: 12,
        kills: 5,
        waveIndex: 0,
      });
    });

    expect(battleState.props?.reward).toEqual({
      clear: { coins: first.coinReward.clear, state: "guest" },
      threeStars: { coins: first.coinReward.threeStars, state: "guest" },
      guestCoinsPending: first.coinReward.clear + first.coinReward.threeStars,
    });

    // 結算把星數寫進存檔之後，這一場的明細不能跟著變。
    saveState.levelStars = { [first.id]: 3 };
    act(() => root.render(<SweetheartDefenders />));
    expect(battleState.props?.reward?.guestCoinsPending).toBe(
      first.coinReward.clear + first.coinReward.threeStars,
    );

    // 重試是新的一場，上一場的明細要清掉。
    act(() => battleState.props!.onRetry());
    expect(battleState.props?.reward).toBeUndefined();
  });
});
