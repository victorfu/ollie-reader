import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { MUSHROOM_CONFIG } from "../lib/constants";
import { HEIGHT } from "./constants";

const buildLevelsSpy = vi.hoisted(() => vi.fn());
vi.mock("./levels", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./levels")>();
  return {
    ...actual,
    buildLevels: (...args: unknown[]) => {
      buildLevelsSpy(...args);
      return [{
        ...actual.BASE_LEVELS[0],
        platforms: [], enemies: [], coins: [],
        powerups: [{ x: 98, y: HEIGHT - 116, r: 15, type: "star", taken: false }],
        flag: { x: 3000, y: 200, h: 300 },
      }];
    },
  };
});
vi.mock("./sprites", async (importOriginal) => ({
  ...await importOriginal<typeof import("./sprites")>(),
  drawHero: vi.fn(),
}));
vi.mock("framer-motion", () => ({ useReducedMotion: () => true }));
import MushroomAdventure from "./MushroomAdventure";
import { drawHero } from "./sprites";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

// Mounts the game on a level with no ground and a star at the spawn point,
// with requestAnimationFrame driven by hand in 50 ms steps.
function mountGame() {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const callbacks = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callbacks.set(++frameId, callback);
    return frameId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => callbacks.delete(id));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const fillText = vi.fn();
  const translate = vi.fn();
  const context = new Proxy({
    fillText,
    translate,
    measureText: () => ({ width: 30 }),
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
  }, {
    get: (target, key) => Reflect.get(target, key) ?? (() => {}),
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(<MushroomAdventure />));
  let time = performance.now();
  return {
    fillText,
    translate,
    click: (label: string) =>
      act(() => [...host.querySelectorAll("button")].find(button => button.textContent?.includes(label))!.click()),
    hasButton: (label: string) =>
      [...host.querySelectorAll("button")].some(button => button.textContent?.includes(label)),
    frame: () => act(() => {
      time += 50;
      const pending = [...callbacks.values()];
      callbacks.clear();
      pending.forEach(callback => callback(time));
    }),
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

it("respawns immediately after falling with a star still active", () => {
  const game = mountGame();
  try {
    game.click("直接開始");
    game.frame();
    expect(vi.mocked(drawHero).mock.lastCall?.[2]).toBe(true);
    for (let index = 0; index < 13; index++) game.frame();
    expect(game.fillText).toHaveBeenCalledWith("❤️❤️", expect.any(Number), expect.any(Number));
    expect(vi.mocked(drawHero).mock.lastCall?.[1].y).toBeLessThan(HEIGHT);
  } finally {
    game.unmount();
  }
});

it("does not shake the screen when reduced motion is preferred", () => {
  const game = mountGame();
  try {
    game.click("直接開始");
    game.frame(); // collects the star, so no sprite translates remain
    game.translate.mockClear();
    // Fall once: losing a life starts a 0.3 s screen shake.
    for (let index = 0; index < 15; index++) game.frame();
    expect(game.fillText).toHaveBeenCalledWith("❤️❤️", expect.any(Number), expect.any(Number));
    // The only remaining translate is the horizontal camera offset.
    for (const [, y] of game.translate.mock.calls) expect(y).toBe(0);
  } finally {
    game.unmount();
  }
});

it("shows a new best score in the HUD while still playing", () => {
  const game = mountGame();
  try {
    game.click("直接開始");
    game.frame(); // collects the star: 20 points, previous best 0
    game.frame();
    expect(game.fillText).toHaveBeenCalledWith("最佳 20", expect.any(Number), expect.any(Number));
  } finally {
    game.unmount();
  }
});

it("saves the best score when quitting to the menu from pause", () => {
  const game = mountGame();
  try {
    game.click("直接開始");
    game.frame();
    game.frame();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    game.click("回主選單");
    expect(localStorage.getItem(MUSHROOM_CONFIG.BEST_SCORE_KEY)).toBe("20");
  } finally {
    game.unmount();
  }
});

it("saves the best score when the game is closed mid-run", () => {
  const game = mountGame();
  game.click("直接開始");
  game.frame();
  game.frame();
  game.unmount();
  expect(localStorage.getItem(MUSHROOM_CONFIG.BEST_SCORE_KEY)).toBe("20");
});

it("keeps the same generated layout when retrying a level", () => {
  const game = mountGame();
  try {
    game.click("直接開始");
    const builtForRun = buildLevelsSpy.mock.calls.length;
    for (let index = 0; index < 80 && !game.hasButton("再試"); index++) game.frame();
    game.click("再試");
    expect(buildLevelsSpy.mock.calls.length).toBe(builtForRun);

    // Pausing and restarting the level keeps it too.
    game.frame();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    game.click("重新開始本關");
    expect(buildLevelsSpy.mock.calls.length).toBe(builtForRun);

    // A fresh run from the menu gets a new layout.
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    game.click("回主選單");
    game.click("直接開始");
    expect(buildLevelsSpy.mock.calls.length).toBe(builtForRun + 1);
  } finally {
    game.unmount();
  }
});
