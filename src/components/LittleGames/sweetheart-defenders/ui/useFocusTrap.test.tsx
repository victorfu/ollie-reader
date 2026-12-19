import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ExitConfirmDialog } from "./ExitConfirmDialog";
import { Popup } from "./Popup";
import { ResultDialog } from "./ResultDialog";

beforeAll(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

function press(key: string, shiftKey = false) {
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }),
    );
  });
}

/** 遊戲裡的對話框：開的時候把焦點帶進來、Tab 不會跑到後面的畫面、關掉還回去。 */
describe("game dialogs keep keyboard focus inside", () => {
  let host: HTMLDivElement;
  let root: Root;
  let opener: HTMLButtonElement;

  beforeEach(() => {
    opener = document.createElement("button");
    opener.textContent = "opener";
    document.body.appendChild(opener);
    opener.focus();

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    opener.remove();
  });

  it("moves focus into a popup, wraps Tab at both ends, and restores focus on close", () => {
    const onClose = vi.fn();
    act(() =>
      root.render(
        <Popup titleKey="defenders.dex.title" onClose={onClose}>
          <button type="button">inside-a</button>
          <button type="button">inside-b</button>
        </Popup>,
      ),
    );

    const dialog = host.querySelector('[role="dialog"]') as HTMLElement;
    const focusable = [...dialog.querySelectorAll("button")];
    expect(dialog.contains(document.activeElement)).toBe(true);

    focusable[focusable.length - 1].focus();
    press("Tab");
    expect(document.activeElement).toBe(focusable[0]);

    press("Tab", true);
    expect(document.activeElement).toBe(focusable[focusable.length - 1]);

    press("Escape");
    expect(onClose).toHaveBeenCalledOnce();

    act(() => root.render(null));
    expect(document.activeElement).toBe(opener);
  });

  it("keeps focus inside the leave-battle confirmation", () => {
    act(() =>
      root.render(<ExitConfirmDialog onStay={() => {}} onLeave={() => {}} />),
    );

    const dialog = host.querySelector('[role="alertdialog"]') as HTMLElement;
    const buttons = [...dialog.querySelectorAll("button")];
    expect(document.activeElement).toBe(buttons[0]);

    buttons[1].focus();
    press("Tab");
    expect(document.activeElement).toBe(buttons[0]);
  });

  it("makes the result screen a labelled dialog that holds focus", () => {
    act(() =>
      root.render(
        <ResultDialog
          outcome={{ phase: "lost", cakes: 0, maxCakes: 12, kills: 3, waveIndex: 1 }}
          coinsEarned={0}
          isSettling={false}
          settlementError={null}
          totalWaves={5}
          onRetry={() => {}}
          onExit={() => {}}
        />,
      ),
    );

    const dialog = host.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const labelId = dialog.getAttribute("aria-labelledby");
    expect(labelId && document.getElementById(labelId)?.textContent).toContain(
      "這次撐到第 2 波",
    );
    expect(dialog.contains(document.activeElement)).toBe(true);

    const buttons = [...dialog.querySelectorAll("button")];
    buttons[buttons.length - 1].focus();
    press("Tab");
    expect(document.activeElement).toBe(buttons[0]);
  });
});
