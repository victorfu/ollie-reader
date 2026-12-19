import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEVELS } from "../data/levels";
import { getCharacter } from "../data/characters";
import {
  compileLevel,
  createBattle,
  stepSimulation,
} from "../engine/simulation";
import { snapshotBattle, type BattleSnapshot } from "../engine/snapshot";
import type { RunOutcome } from "../engine/progress";
import type { AudioControls } from "../useAudioSettings";
import { BattleScreen } from "./BattleScreen";

vi.mock("../audio", () => ({
  playMusic: vi.fn(),
  playSfx: vi.fn(),
  stopMusic: vi.fn(),
  shotSfxFor: vi.fn(() => null),
}));
vi.mock("../render/celebrate", () => ({ celebrateClear: vi.fn() }));
vi.mock("../render/renderer", () => ({
  renderBattle: vi.fn(),
}));
vi.mock("../render/sprites", () => ({ preloadSprites: vi.fn() }));

/**
 * 戰鬥存檔點與還原：模擬是真的（不 mock），只把畫布與 rAF 換成假的。
 */

const AUDIO: AudioControls = {
  settings: { music: 0.4, sfx: 0.7, muted: true },
  setMuted: vi.fn(),
  setMusicVolume: vi.fn(),
  setSfxVolume: vi.fn(),
};

const LEVEL = LEVELS[0];
const SQUAD = [getCharacter("pochacco")!, getCharacter("shiro")!];
const SQUAD_IDS = SQUAD.map((character) => character.id);

/** 打到第 3 波開打前、場上有一座升過級的塔的快照。 */
function makeSnapshot(): BattleSnapshot {
  const compiled = compileLevel(LEVEL);
  const state = createBattle(compiled, 1);
  stepSimulation(
    state,
    compiled,
    [
      { kind: "placeTower", slotId: compiled.slots[0].id, characterId: "shiro" },
      { kind: "upgradeTower", slotId: compiled.slots[0].id },
    ],
    0,
  );
  state.waveIndex = 2;
  state.cakes = 9;
  state.frosting = 321;
  return snapshotBattle(state, compiled, SQUAD_IDS)!;
}

describe("BattleScreen checkpoints and resume", () => {
  let container: HTMLDivElement;
  let root: Root;
  let nextFrameId: number;
  let frames: Map<number, FrameRequestCallback>;
  let now: number;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    nextFrameId = 1;
    frames = new Map();
    now = performance.now();

    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => {
        const id = nextFrameId++;
        frames.set(id, callback);
        return id;
      }),
    );
    vi.stubGlobal(
      "cancelAnimationFrame",
      vi.fn((id: number) => frames.delete(id)),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      setTransform: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function frame(advanceMs = 16) {
    // 第一次載入模組很慢時，元件記下的起始時間可能已經超過 now。
    now = Math.max(now, performance.now()) + advanceMs;
    const pending = [...frames.values()];
    frames.clear();
    act(() => {
      for (const callback of pending) callback(now);
    });
  }

  function render(options: {
    resumeFrom?: BattleSnapshot | null;
    onCheckpoint?: (snapshot: BattleSnapshot | null) => void;
    onFinished?: (outcome: RunOutcome) => void;
  }) {
    act(() => {
      root.render(
        <BattleScreen
          level={LEVEL}
          availableCharacters={SQUAD}
          audio={AUDIO}
          coinsEarned={0}
          isSettling={false}
          settlementError={null}
          resumeFrom={options.resumeFrom ?? null}
          onCheckpoint={options.onCheckpoint}
          onExit={vi.fn()}
          onRetry={vi.fn()}
          onFinished={options.onFinished ?? vi.fn()}
        />,
      );
    });
  }

  const notice = () => container.querySelector('[data-testid="resume-notice"]');

  it("saves a checkpoint as soon as a fresh battle starts", () => {
    const checkpoints: (BattleSnapshot | null)[] = [];
    render({ onCheckpoint: (snapshot) => checkpoints.push(snapshot) });

    frame();

    expect(checkpoints).toHaveLength(1);
    expect(checkpoints[0]).toMatchObject({
      levelId: LEVEL.id,
      waveIndex: 0,
      squadIds: SQUAD_IDS,
      towers: [],
    });
    expect(notice()).toBeNull();
  });

  it("does not write a checkpoint on every frame", () => {
    const onCheckpoint = vi.fn();
    render({ onCheckpoint });

    for (let i = 0; i < 30; i += 1) frame();

    expect(onCheckpoint).toHaveBeenCalledTimes(1);
  });

  it("resumes the saved wave paused, with a notice naming the wave", () => {
    const snapshot = makeSnapshot();
    const checkpoints: (BattleSnapshot | null)[] = [];
    render({
      resumeFrom: snapshot,
      onCheckpoint: (taken) => checkpoints.push(taken),
    });

    expect(notice()?.textContent).toContain("戰鬥已恢復 — 第 3 波");
    // HUD 讀的是還原後的狀態。
    expect(container.textContent).toContain("321");

    // 暫停中：時間不走，準備倒數不會掉。
    for (let i = 0; i < 20; i += 1) frame(100);
    const latest = checkpoints.at(-1)!;
    expect(latest.prepMs).toBe(snapshot.prepMs);
    expect(latest.waveIndex).toBe(2);
    expect(latest.towers).toEqual(snapshot.towers);
  });

  it("carries on once the player taps continue", () => {
    const snapshot = makeSnapshot();
    render({ resumeFrom: snapshot });

    const button = notice()!.querySelector("button")!;
    expect(button.className).toContain("min-h-11");
    act(() => button.click());

    expect(notice()).toBeNull();

    // 時間開始走：HUD 上的準備倒數會往下掉。
    const before = container.textContent;
    for (let i = 0; i < 60; i += 1) frame(100);
    expect(container.textContent).not.toBe(before);
  });

  it("falls back to a fresh battle when the snapshot does not fit the level", () => {
    const checkpoints: (BattleSnapshot | null)[] = [];
    render({
      resumeFrom: { ...makeSnapshot(), levelId: LEVELS[1].id },
      onCheckpoint: (snapshot) => checkpoints.push(snapshot),
    });

    frame();

    expect(notice()).toBeNull();
    expect(checkpoints[0]).toMatchObject({ waveIndex: 0, towers: [] });
  });

  it("clears the checkpoint before reporting the result, exactly once", () => {
    const events: string[] = [];
    const snapshot = { ...makeSnapshot(), cakes: 1 };
    render({
      resumeFrom: snapshot,
      onCheckpoint: (taken) => events.push(taken ? "save" : "clear"),
      onFinished: (outcome) => events.push(`finished:${outcome.phase}`),
    });
    act(() => notice()!.querySelector("button")!.click());

    // 不蓋塔一路放著跑，怪把剩下的那塊蛋糕偷走為止。
    for (let i = 0; i < 4000 && !events.some((e) => e.startsWith("finished")); i += 1) {
      frame(250);
    }
    for (let i = 0; i < 10; i += 1) frame(250);

    expect(events.filter((event) => event.startsWith("finished"))).toEqual([
      "finished:lost",
    ]);
    expect(events.filter((event) => event === "clear")).toHaveLength(1);
    expect(events.indexOf("clear")).toBeLessThan(events.indexOf("finished:lost"));
    // 結算之後不會再把快照寫回去。
    expect(events.lastIndexOf("save")).toBeLessThan(events.indexOf("clear"));
  });
});
