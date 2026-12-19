import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BattleSnapshot } from "./engine/snapshot";

const authState = vi.hoisted(() => ({
  user: { uid: "uid-a" } as { uid: string } | null,
}));
const campaignMocks = vi.hoisted(() => ({ recordResult: vi.fn() }));
const battleState = vi.hoisted(() => ({
  mounts: 0,
  props: null as null | {
    level: { id: string };
    availableCharacters: { id: string }[];
    resumeFrom?: unknown;
    onCheckpoint?: (snapshot: unknown) => void;
    onExit: () => void;
    onRetry: () => void;
    onFinished: (outcome: {
      phase: "cleared" | "lost";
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
      levelStars: { "shop-path": 3 },
      bestWave: {},
      claimedClear: [],
      claimedThreeStars: [],
      updatedAt: 0,
    },
    status: "saved",
    isSignedIn: true,
    lastRecovery: null,
    recordResult: campaignMocks.recordResult,
  }),
}));
vi.mock("./useTowerRoster", async () => {
  const { CHARACTERS, DEFAULT_ROSTER_IDS } = await import("./data/characters");
  const available = CHARACTERS.filter((character) =>
    DEFAULT_ROSTER_IDS.includes(character.id),
  );
  return {
    useTowerRoster: () => ({
      available,
      availableIds: available.map((character) => character.id),
      ownedCount: 0,
      isSignedIn: true,
    }),
  };
});
vi.mock("./useAudioSettings", () => ({
  useAudioSettings: () => ({
    settings: { music: 0.4, sfx: 0.7, muted: false },
    setMuted: vi.fn(),
    setMusicVolume: vi.fn(),
    setSfxVolume: vi.fn(),
  }),
}));
vi.mock("./ui/TitleScreen", () => ({
  TitleScreen: () => <div data-testid="title" />,
}));
vi.mock("./ui/SquadSelect", () => ({
  SquadSelect: ({ onStart }: { onStart: (ids: string[]) => void }) => (
    <div data-testid="squad">
      <button type="button" onClick={() => onStart(["usahana"])}>
        只帶應援
      </button>
      <button type="button" onClick={() => onStart(["shiro", "pochacco"])}>
        開始戰鬥
      </button>
    </div>
  ),
}));
vi.mock("./ui/BattleScreen", async () => {
  const { useState } = await import("react");
  return {
    BattleScreen: (props: NonNullable<typeof battleState.props>) => {
      useState(() => {
        battleState.mounts += 1;
      });
      battleState.props = props;
      return <div data-testid="battle" />;
    },
  };
});

import SweetheartDefenders from "./SweetheartDefenders";
import { LEVELS } from "./data/levels";
import { compileLevel, createBattle, stepSimulation } from "./engine/simulation";
import { snapshotBattle } from "./engine/snapshot";
import {
  getBattleSnapshotKey,
  readBattleSnapshot,
  writeBattleSnapshot,
  writeScreenSession,
} from "./screenSession";

/**
 * 整頁重新載入之後：有合法的戰鬥快照就直接接回那一場，沒有才退回選隊畫面。
 * 快照在打完、離開、重來時都要清掉，而且結算只會發生一次。
 */

const LEVEL = LEVELS[0];
const SQUAD_IDS = ["pochacco", "shiro"];

function makeSnapshot(waveIndex = 4): BattleSnapshot {
  const compiled = compileLevel(LEVEL);
  const state = createBattle(compiled, 1);
  stepSimulation(
    state,
    compiled,
    [{ kind: "placeTower", slotId: compiled.slots[0].id, characterId: "shiro" }],
    0,
  );
  state.waveIndex = waveIndex;
  return snapshotBattle(state, compiled, SQUAD_IDS)!;
}

const OUTCOME = {
  phase: "cleared",
  cakes: 12,
  maxCakes: 12,
  kills: 40,
  waveIndex: 9,
} as const;

let host: HTMLDivElement;
let root: Root;

const shows = (testId: string) =>
  host.querySelector(`[data-testid="${testId}"]`) !== null;

beforeEach(() => {
  sessionStorage.clear();
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  campaignMocks.recordResult.mockResolvedValue({ coinsEarned: 0, deferred: false });
  battleState.props = null;
  battleState.mounts = 0;
  authState.user = { uid: "uid-a" };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("resuming a battle after a reload", () => {
  it("goes straight back into the saved battle with its squad", () => {
    const snapshot = makeSnapshot();
    writeBattleSnapshot("uid-a", snapshot);
    writeScreenSession("uid-a", LEVEL.id);

    act(() => root.render(<SweetheartDefenders />));

    expect(shows("battle")).toBe(true);
    expect(battleState.props?.level.id).toBe(LEVEL.id);
    expect(battleState.props?.resumeFrom).toEqual(snapshot);
    expect(
      battleState.props?.availableCharacters.map((character) => character.id).sort(),
    ).toEqual([...SQUAD_IDS].sort());
  });

  it("falls back to squad select when there is no snapshot", () => {
    writeScreenSession("uid-a", LEVEL.id);

    act(() => root.render(<SweetheartDefenders />));

    expect(shows("squad")).toBe(true);
    expect(shows("battle")).toBe(false);
  });

  it("ignores and removes a corrupt snapshot", () => {
    writeScreenSession("uid-a", LEVEL.id);
    sessionStorage.setItem(getBattleSnapshotKey("uid-a"), '{"version":1,');

    act(() => root.render(<SweetheartDefenders />));

    expect(shows("squad")).toBe(true);
    expect(sessionStorage.getItem(getBattleSnapshotKey("uid-a"))).toBeNull();
  });

  it("never resumes another account's battle", () => {
    writeBattleSnapshot("uid-b", makeSnapshot());

    act(() => root.render(<SweetheartDefenders />));

    expect(shows("battle")).toBe(false);
    expect(readBattleSnapshot("uid-b")).not.toBeNull();
  });

  it("stores the checkpoints the battle hands up, per account", () => {
    writeBattleSnapshot("uid-a", makeSnapshot(2));
    act(() => root.render(<SweetheartDefenders />));

    const next = makeSnapshot(3);
    act(() => battleState.props?.onCheckpoint?.(next));
    expect(readBattleSnapshot("uid-a")).toEqual(next);

    act(() => battleState.props?.onCheckpoint?.(null));
    expect(readBattleSnapshot("uid-a")).toBeNull();
  });

  it("settles a resumed battle exactly once and leaves nothing to resume", async () => {
    writeBattleSnapshot("uid-a", makeSnapshot(9));
    act(() => root.render(<SweetheartDefenders />));

    // BattleScreen 的順序：先清存檔點，再回報結果。
    await act(async () => {
      battleState.props?.onCheckpoint?.(null);
      battleState.props?.onFinished(OUTCOME);
      // 重複回報（例如重繪後的舊 callback）不能再結算一次。
      battleState.props?.onFinished(OUTCOME);
    });

    expect(campaignMocks.recordResult).toHaveBeenCalledTimes(1);
    expect(campaignMocks.recordResult).toHaveBeenCalledWith(LEVEL.id, OUTCOME);
    expect(readBattleSnapshot("uid-a")).toBeNull();

    // 結算後重新載入：沒有快照，回到選隊畫面，不會再打一次、再結算一次。
    act(() => root.unmount());
    root = createRoot(host);
    act(() => root.render(<SweetheartDefenders />));

    expect(shows("battle")).toBe(false);
    expect(campaignMocks.recordResult).toHaveBeenCalledTimes(1);
  });

  it("clears the snapshot and starts over on retry", () => {
    writeBattleSnapshot("uid-a", makeSnapshot());
    act(() => root.render(<SweetheartDefenders />));
    expect(battleState.mounts).toBe(1);

    act(() => battleState.props?.onRetry());

    expect(readBattleSnapshot("uid-a")).toBeNull();
    // 重來是全新的一場，不能又帶著舊快照接回去。
    expect(battleState.mounts).toBe(2);
    expect(battleState.props?.resumeFrom ?? null).toBeNull();
  });

  it("clears the snapshot on a deliberate exit", () => {
    writeBattleSnapshot("uid-a", makeSnapshot());
    act(() => root.render(<SweetheartDefenders />));

    act(() => battleState.props?.onExit());

    expect(shows("title")).toBe(true);
    expect(readBattleSnapshot("uid-a")).toBeNull();
  });

  it("starts a newly chosen battle fresh, without an old snapshot", () => {
    writeScreenSession("uid-a", LEVEL.id);
    act(() => root.render(<SweetheartDefenders />));
    // 另一個分頁、或上一輪留下來的舊快照。
    writeBattleSnapshot("uid-a", makeSnapshot());

    act(() =>
      [...host.querySelectorAll("button")]
        .find((button) => button.textContent === "開始戰鬥")!
        .click(),
    );

    expect(shows("battle")).toBe(true);
    expect(battleState.props?.resumeFrom ?? null).toBeNull();
    expect(readBattleSnapshot("uid-a")).toBeNull();
  });

  it("refuses to start a squad that cannot hurt anything", () => {
    writeScreenSession("uid-a", LEVEL.id);
    act(() => root.render(<SweetheartDefenders />));

    act(() =>
      [...host.querySelectorAll("button")]
        .find((button) => button.textContent === "只帶應援")!
        .click(),
    );

    expect(shows("battle")).toBe(false);
    expect(shows("squad")).toBe(true);
  });
});
