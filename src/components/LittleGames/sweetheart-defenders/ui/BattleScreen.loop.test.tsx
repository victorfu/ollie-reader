import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEVELS } from "../data/levels";
import { getCharacter } from "../data/characters";
import { getEnemy } from "../data/enemies";
import { previewWave } from "../engine/waves";
import type { AudioControls } from "../useAudioSettings";
import type { BattleState, Command, LiveEnemy } from "../types";
import { BattleScreen } from "./BattleScreen";
import { playSfx } from "../audio";
import { renderBattle } from "../render/renderer";

/**
 * 主迴圈的生命週期與「由狀態觸發」的聲音：
 * - 結算完、特效淡完之後迴圈要停，不能在結算視窗後面空轉到天荒地老
 * - 開火／擊倒／Boss 登場的聲音交給 battleSounds 的 tracker
 * - 絕招的聲音只在真的放出去時才響
 *
 * 模擬換成一個可以隨測試改寫的腳本，才能精確擺出每一種狀態。
 */

const script = vi.hoisted(() => ({
  step: (state: unknown, commands: unknown[]) => {
    void state;
    void commands;
  },
  commands: [] as unknown[],
  tracker: { update: null as null | ReturnType<typeof import("vitest").vi.fn> },
  trackersCreated: 0,
}));

vi.mock("../audio", () => ({
  playMusic: vi.fn(),
  playSfx: vi.fn(),
  stopMusic: vi.fn(),
  shotSfxFor: vi.fn(() => null),
}));
vi.mock("../battleSounds", () => ({
  createBattleSoundTracker: () => {
    script.trackersCreated += 1;
    return { update: script.tracker.update };
  },
}));
vi.mock("../render/celebrate", () => ({ celebrateClear: vi.fn() }));
vi.mock("../render/renderer", () => ({ renderBattle: vi.fn() }));
vi.mock("../render/sprites", () => ({ preloadSprites: vi.fn() }));
vi.mock("../engine/simulation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../engine/simulation")>();
  return {
    ...actual,
    stepSimulation: vi.fn((state: unknown, _level: unknown, commands: unknown[]) => {
      script.commands.push(...commands);
      script.step(state, commands);
      return state;
    }),
  };
});

const AUDIO: AudioControls = {
  settings: { music: 0.4, sfx: 0.7, muted: true },
  setMuted: vi.fn(),
  setMusicVolume: vi.fn(),
  setSfxVolume: vi.fn(),
};

const LEVEL = LEVELS[0];
const POCHACCO = getCharacter("pochacco")!;

const FADING_EFFECT = {
  uid: 1,
  kind: "pop",
  x: 0,
  y: 0,
  radius: 10,
  ageMs: 0,
  lifeMs: 300,
  color: "#fff",
} as const;

describe("BattleScreen main loop", () => {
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
    script.step = () => {};
    script.commands = [];
    script.tracker.update = vi.fn();
    script.trackersCreated = 0;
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

  function frame(advanceMs = 100) {
    // 第一次載入模組很慢時，元件記下的起始時間可能已經超過 now。
    now = Math.max(now, performance.now()) + advanceMs;
    const pending = [...frames.values()];
    frames.clear();
    act(() => {
      for (const callback of pending) callback(now);
    });
  }

  function render(key = "run-0", showTutorial = false) {
    act(() => {
      root.render(
        <BattleScreen
          key={key}
          showTutorial={showTutorial}
          level={LEVEL}
          availableCharacters={[POCHACCO]}
          audio={AUDIO}
          coinsEarned={0}
          isSettling={false}
          settlementError={null}
          onExit={vi.fn()}
          onRetry={vi.fn()}
          onFinished={vi.fn()}
        />,
      );
    });
  }

  const renders = () => vi.mocked(renderBattle).mock.calls.length;

  it("holds the first countdown until the tutorial is skipped", () => {
    script.step = vi.fn();
    render("tutorial", true);
    frame();
    expect(script.step).not.toHaveBeenCalled();
    const skip = [...container.querySelectorAll("button")].find((b) => b.textContent === "跳過教學")!;
    act(() => skip.click());
    frame();
    expect(script.step).toHaveBeenCalled();
  });

  it("scouts a future wave without advancing or buying, then opens a preview", () => {
    script.step = vi.fn();
    render();
    act(() => container.querySelector<HTMLButtonElement>(".td-wave-number")!.click());
    act(() => container.querySelector<HTMLButtonElement>(".td-scout-nav button:last-child")!.click());
    frame();
    expect(script.step).not.toHaveBeenCalled();
    expect(container.querySelector(".td-scout-nav")?.textContent).toContain("第 2 波");
    act(() => container.querySelector<HTMLButtonElement>(".td-plan .td-primary")!.click());
    frame();
    expect(script.step).toHaveBeenCalled();
    expect(script.commands).toHaveLength(0);
    expect(container.querySelector(".td-panel")?.textContent).toContain("第 2 波");
    expect(container.querySelector(".td-candidate[aria-pressed=true]")).toBe(document.activeElement);
    act(() => container.querySelector<HTMLButtonElement>(".td-purchase")!.click());
    frame();
    expect(script.commands).toMatchObject([{ kind: "placeTower", characterId: POCHACCO.id }]);
  });

  it("keeps arrow focus on one spot and restores it after Escape", () => {
    render();
    const canvas = container.querySelector("canvas")!;
    const key = (key: string) => act(() => {
      canvas.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });
    key("ArrowRight");
    const first = container.querySelector(".td-slot-cursor")?.getAttribute("data-slot");
    key("ArrowDown");
    const cursor = container.querySelector(".td-slot-cursor");
    expect(cursor?.getAttribute("data-slot")).not.toBe(first);
    expect(container.querySelectorAll(".td-slot-cursor")).toHaveLength(1);
    key("Enter");
    expect(document.activeElement).toBe(container.querySelector(".td-candidate"));
    key("Escape");
    expect(container.querySelector(".td-panel")).toBeNull();
    expect(document.activeElement).toBe(canvas);
    expect(container.querySelector(".td-slot-cursor")).toBe(cursor);
  });

  it("pauses the simulation while browsing all monster portraits and resumes on Escape", () => {
    script.step = vi.fn();
    render();
    const preview = container.querySelector<HTMLButtonElement>("header button:has(img)")!;
    act(() => preview.click());
    frame();
    expect(script.step).not.toHaveBeenCalled();
    const guide = container.querySelector('[role="dialog"]')!;
    expect(guide.querySelectorAll("button img")).toHaveLength(10);
    expect(guide.textContent).toContain("雙倍傷害");
    act(() => guide.querySelector<HTMLButtonElement>('[aria-label="棒棒糖旋風"]')!.click());
    expect(guide.textContent).toContain("免疫所有減速");
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    frame();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(script.step).toHaveBeenCalled();
  });

  describe("stopping once the battle is over", () => {
    it("stops asking for frames once the result is in and nothing is left to fade", () => {
      script.step = (state) => {
        (state as BattleState).phase = "cleared";
      };
      render();

      frame();

      expect(container.querySelector('[role="dialog"], [role="alertdialog"]')).not.toBeNull();
      expect(frames.size).toBe(0);
      const drawn = renders();
      frame();
      frame();
      expect(renders()).toBe(drawn);
    });

    it("keeps drawing until the last effect has faded, then stops", () => {
      let calls = 0;
      script.step = (state) => {
        const battle = state as BattleState;
        calls += 1;
        battle.phase = "lost";
        battle.effects = calls < 12 ? [{ ...FADING_EFFECT }] : [];
      };
      render();

      frame();
      expect(frames.size).toBe(1);
      const drawnAtResult = renders();

      for (let i = 0; i < 10 && frames.size > 0; i += 1) frame();

      expect(frames.size).toBe(0);
      expect(renders()).toBeGreaterThan(drawnAtResult);
    });

    it("keeps running for as long as the battle is still being played", () => {
      render();

      for (let i = 0; i < 20; i += 1) frame();

      expect(frames.size).toBe(1);
      expect(renders()).toBe(20);
    });

    it("starts a fresh loop when the battle is retried", () => {
      script.step = (state) => {
        (state as BattleState).phase = "cleared";
      };
      render("run-0");
      frame();
      expect(frames.size).toBe(0);

      // 重試 = 呼叫端換 key，整個 BattleScreen 重建。
      script.step = () => {};
      render("run-1");

      expect(frames.size).toBe(1);
      const drawn = renders();
      frame();
      frame();
      expect(renders()).toBe(drawn + 2);
      expect(frames.size).toBe(1);
    });

    it("redraws once when the canvas is resized after the loop has stopped", () => {
      script.step = (state) => {
        (state as BattleState).phase = "cleared";
      };
      render();
      frame();
      expect(frames.size).toBe(0);
      const drawn = renders();

      // 改 canvas 的寬高會把畫面清空；停下來的迴圈得補畫一幀。
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      expect(frames.size).toBe(1);
      frame();

      expect(renders()).toBe(drawn + 1);
      expect(frames.size).toBe(0);
    });
  });

  describe("state-driven sounds", () => {
    it("hands every rendered frame to one battle sound tracker", () => {
      render();

      frame();
      frame();
      frame();

      expect(script.trackersCreated).toBe(1);
      expect(script.tracker.update).toHaveBeenCalledTimes(3);
      const [state] = script.tracker.update!.mock.calls[0];
      expect(state).toBe(vi.mocked(renderBattle).mock.calls[0][1]);
    });

    it("leaves the boss warning to the tracker instead of playing it at wave start", () => {
      const bossWave = LEVEL.waves.findIndex((wave) =>
        previewWave(wave).some((entry) => getEnemy(entry.kind).boss),
      );
      expect(bossWave).toBeGreaterThanOrEqual(0);
      script.step = (state) => {
        const battle = state as BattleState;
        battle.phase = "wave";
        battle.waveIndex = bossWave;
      };
      render();

      frame();

      expect(playSfx).toHaveBeenCalledWith("waveStart");
      // Boss 要等真的走進場才警告；那一聲由 tracker 負責。
      expect(playSfx).not.toHaveBeenCalledWith("bossWarn");
    });
  });

  describe("ultimate sounds", () => {
    let live: BattleState;

    const enemy = (): LiveEnemy =>
      ({ uid: 99, kind: "gumdrop", hp: 10, maxHp: 10, x: 0, y: 0 }) as LiveEnemy;

    /** 場上有一座 Pochacco、絕招與大絕招都充滿、路上有一隻怪。 */
    function readyBattle() {
      script.step = (state) => {
        live = state as BattleState;
        if (live.towers.length === 0) {
          live.phase = "wave";
          live.towers.push({
            slotId: "s1",
            characterId: POCHACCO.id,
            level: 1,
            spec: null,
            targeting: "first",
            paid: 60,
            cooldownMs: 0,
            totalDamage: 0,
            recoilMs: 0,
            comboHits: 0,
            comboTargetUid: 0,
            frenzyMs: 0,
          });
          live.ultimateCharge[POCHACCO.id] = 1;
          live.teamCharge = 1;
          live.enemies = [enemy()];
        }
      };
      render();
      frame();
      vi.mocked(playSfx).mockClear();
    }

    const button = (namePart: string) => {
      const found = [...container.querySelectorAll("button")].find((each) =>
        (each.getAttribute("aria-label") ?? "").includes(namePart),
      );
      if (!found) throw new Error(`找不到「${namePart}」的按鈕`);
      return found;
    };

    const sent = (kind: Command["kind"]) =>
      (script.commands as Command[]).filter((command) => command.kind === kind);

    it("keeps super moves available during construction and closes the panel with Escape", () => {
      readyBattle();
      const key = (target: EventTarget, key: string) => act(() => {
        target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      });
      key(container.querySelector("canvas")!, "ArrowRight");
      expect(container.querySelector(".td-panel")).not.toBeNull();
      key(window, "1");
      frame();
      expect(sent("castUltimate")).toHaveLength(1);
      key(window, "Escape");
      expect(container.querySelector(".td-panel")).toBeNull();
    });

    it("plays the ultimate sound when a character's ultimate goes off", () => {
      readyBattle();

      act(() => button("彈幕").click());
      frame();

      expect(playSfx).toHaveBeenCalledWith("ultimate");
      expect(playSfx).not.toHaveBeenCalledWith("upgrade");
      expect(sent("castUltimate")).toHaveLength(1);
    });

    it("plays the team sound when the team ultimate goes off", () => {
      readyBattle();

      act(() => button("甜心總動員").click());
      frame();

      expect(playSfx).toHaveBeenCalledWith("teamUltimate");
      expect(playSfx).not.toHaveBeenCalledWith("unlock");
      expect(sent("castTeamUltimate")).toHaveLength(1);
    });

    it("stays quiet when the press comes too late to cast", () => {
      readyBattle();
      // 按鈕還亮著（畫面是上一幀的），但模擬這邊已經放不出去了。
      live.ultimateCharge[POCHACCO.id] = 0.4;
      live.enemies = [];

      act(() => button("彈幕").click());
      act(() => button("甜心總動員").click());

      expect(playSfx).not.toHaveBeenCalledWith("ultimate");
      expect(playSfx).not.toHaveBeenCalledWith("teamUltimate");
    });
  });
});
