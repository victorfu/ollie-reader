import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEVELS } from "../data/levels";
import type { AudioControls } from "../useAudioSettings";
import { BattleScreen } from "./BattleScreen";
import { ROTATE_DISMISSED_KEY } from "./RotateNotice";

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

const AUDIO: AudioControls = {
  settings: { music: 0.4, sfx: 0.7, muted: true },
  setMuted: vi.fn(),
  setMusicVolume: vi.fn(),
  setSfxVolume: vi.fn(),
};

/** 教學與「請轉橫」提示接在戰鬥畫面上之後，真的出現在該出現的地方。 */
describe("BattleScreen onboarding", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    window.sessionStorage.removeItem(ROTATE_DISMISSED_KEY);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    // 不跑主迴圈：這裡只看版面接線，戰鬥停在開場的準備階段。
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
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

  function render(props: { showTutorial?: boolean; onTutorialDone?: () => void }) {
    act(() =>
      root.render(
        <BattleScreen
          level={LEVELS[0]}
          availableCharacters={[]}
          audio={AUDIO}
          coinsEarned={0}
          isSettling={false}
          settlementError={null}
          onExit={vi.fn()}
          onRetry={vi.fn()}
          onFinished={vi.fn()}
          {...props}
        />,
      ),
    );
  }

  it("shows the tutorial on request, rings the empty slots, and can be skipped", () => {
    const onTutorialDone = vi.fn();
    render({ showTutorial: true, onTutorialDone });

    expect(container.textContent).toContain("點一個發亮的圓圈");
    expect(
      container.querySelector('[data-tutorial-step="tapSlot"]'),
    ).not.toBeNull();
    expect(container.querySelector(".td-dock .td-prep-hint")).not.toBeNull();
    expect(container.querySelector("header")?.nextElementSibling).toBe(container.querySelector(".td-arena"));
    const rings = container.querySelectorAll("[data-tutorial-ring]");
    expect(rings.length).toBeGreaterThan(0);
    // 圈跟畫布在同一個定位容器裡，才對得上塔位。
    expect(rings[0].closest("div")?.parentElement?.querySelector("canvas")).not.toBeNull();

    const skip = [...container.querySelectorAll("button")].find((button) =>
      (button.textContent ?? "").includes("跳過教學"),
    )!;
    act(() => skip.click());

    expect(onTutorialDone).toHaveBeenCalledOnce();
    expect(container.textContent).not.toContain("點一個發亮的圓圈");
    expect(container.querySelector("[data-tutorial-step]")).toBeNull();
  });

  it("shows no tutorial unless asked", () => {
    render({});

    expect(container.textContent).not.toContain("新手教學");
    expect(container.querySelector("[data-tutorial-ring]")).toBeNull();
  });

  it("asks a portrait phone to rotate, using the stage's real scale", () => {
    vi.stubGlobal("innerWidth", 375);
    vi.stubGlobal("innerHeight", 667);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 375,
      height: 420,
      top: 0,
      left: 0,
      right: 375,
      bottom: 420,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    render({});

    expect(container.textContent).toContain("把裝置轉成橫的");
  });

  it("does not ask to rotate on a roomy landscape stage", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 1000,
      height: 600,
      top: 0,
      left: 0,
      right: 1000,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    render({});

    expect(container.textContent).not.toContain("把裝置轉成橫的");
  });
});
