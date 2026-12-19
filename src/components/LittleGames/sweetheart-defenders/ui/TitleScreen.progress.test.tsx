import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CHARACTERS } from "../data/characters";
import { LEVELS } from "../data/levels";
import type { AudioControls } from "../useAudioSettings";
import { TitleScreen } from "./TitleScreen";

vi.mock("../audio", () => ({
  playMusic: vi.fn(),
  playSfx: vi.fn(),
  stopMusic: vi.fn(),
}));

beforeAll(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

const AUDIO: AudioControls = {
  settings: { muted: true, music: 0.6, sfx: 0.7 },
  setMuted: () => {},
  setMusicVolume: () => {},
  setSfxVolume: () => {},
};

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function renderTitle(
  props: Partial<ComponentProps<typeof TitleScreen>> = {},
): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TitleScreen
        levelStars={{}}
        bestWave={{}}
        availableCharacters={CHARACTERS.slice(0, 3)}
        syncStatus="idle"
        isSignedIn
        audio={AUDIO}
        onStart={() => {}}
        {...props}
      />,
    ),
  );
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function cards(dom: HTMLDivElement): HTMLButtonElement[] {
  return [...dom.querySelectorAll<HTMLButtonElement>("ol button")];
}

describe("TitleScreen level progress", () => {
  it("hides successful cloud saves", () => {
    expect(renderTitle({ syncStatus: "saved" }).querySelector(".td-menu-notes")?.textContent).toBe("");
  });

  it("still warns when cloud sync is offline", () => {
    expect(renderTitle({ syncStatus: "offline" }).textContent).toContain("連不上雲端");
  });

  it("shows best stars on cleared levels and best wave on unfinished ones", () => {
    const dom = renderTitle({
      levelStars: { [LEVELS[0].id]: 2 },
      bestWave: { [LEVELS[0].id]: LEVELS[0].waves.length, [LEVELS[1].id]: 3 },
    });
    const [first, second] = cards(dom);

    expect(first.textContent).toContain("最佳：2 / 3 顆星");
    expect(second.textContent).toContain("最佳紀錄：撐到第 3 波");
    expect(second.textContent).not.toContain("顆星");
  });

  it("says which level unlocks a locked one", () => {
    const dom = renderTitle();
    const locked = cards(dom)[1];

    expect(locked.disabled).toBe(true);
    expect(locked.textContent).toContain(`先通關「${LEVELS[0].nameZh}」`);
    // 鎖頭是圖示，要有唸得出來的名字。
    expect(locked.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe(
      "尚未開放",
    );
  });
});

describe("TitleScreen guest coin note", () => {
  it("tells a guest that clearing levels earns coins after signing in", () => {
    const dom = renderTitle({ isSignedIn: false });

    expect(dom.textContent).toContain("登入之後，通關就能拿扭蛋代幣。");
  });

  it("tells a guest how many coins are waiting", () => {
    const dom = renderTitle({ isSignedIn: false, guestCoinsPending: 100 });

    expect(dom.textContent).toContain("有 100 枚扭蛋代幣在等你，登入就能領。");
  });

  it("says nothing about signing in to a signed-in player", () => {
    const dom = renderTitle({ guestCoinsPending: 100 });

    expect(dom.textContent).not.toContain("登入");
  });
});

describe("TitleScreen tutorial replay", () => {
  it("offers a replay once the tutorial has been seen", () => {
    const onReplayTutorial = vi.fn();
    const dom = renderTitle({ tutorialDone: true, onReplayTutorial });
    const replay = [...dom.querySelectorAll("button")].find((button) =>
      (button.textContent ?? "").includes("重看新手教學"),
    )!;

    act(() => replay.click());
    expect(onReplayTutorial).toHaveBeenCalledOnce();
  });

  it("confirms the tutorial is armed instead of offering a replay", () => {
    const dom = renderTitle({ tutorialDone: false, onReplayTutorial: () => {} });

    expect(dom.textContent).not.toContain("重看新手教學");
  });
});

describe("TitleScreen guest credit notice", () => {
  it("tells a newly signed-in player how many tokens their guest progress earned", () => {
    const onDismiss = vi.fn();
    const view = renderTitle({ guestCredit: 7, onDismissGuestCredit: onDismiss });

    const notice = view.querySelector('[data-testid="guest-credit"]');
    expect(notice?.getAttribute("role")).toBe("status");
    expect(notice?.textContent).toContain("7");

    const dismiss = notice?.querySelector("button");
    expect(dismiss?.getAttribute("aria-label")).toBeTruthy();
    act(() => dismiss?.click());
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("shows nothing when there is no credit to report", () => {
    const view = renderTitle();

    expect(view.querySelector('[data-testid="guest-credit"]')).toBeNull();
  });
});
