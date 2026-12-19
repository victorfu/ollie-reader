import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ROTATE_DISMISSED_KEY, RotateNotice } from "./RotateNotice";

beforeAll(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

describe("rotate-your-device notice", () => {
  let host: HTMLDivElement;
  let root: Root;

  function viewport(width: number, height: number) {
    vi.stubGlobal("innerWidth", width);
    vi.stubGlobal("innerHeight", height);
  }

  beforeEach(() => {
    window.sessionStorage.removeItem(ROTATE_DISMISSED_KEY);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("asks a portrait phone to rotate, and steps aside on “play anyway”", () => {
    viewport(375, 667);
    act(() => root.render(<RotateNotice scale={0.29} />));

    expect(host.textContent).toContain("把裝置轉成橫的");
    const dismiss = [...host.querySelectorAll("button")].find((button) =>
      (button.textContent ?? "").includes("直接玩"),
    )!;
    act(() => dismiss.click());
    expect(host.textContent).toBe("");

    // 重試會重新掛載戰鬥畫面；這個分頁裡不要每一場都再問一次。
    act(() => root.render(null));
    act(() => root.render(<RotateNotice scale={0.29} />));
    expect(host.textContent).toBe("");
  });

  it("stays out of the way in landscape and on roomy screens", () => {
    viewport(667, 375);
    act(() => root.render(<RotateNotice scale={0.29} />));
    expect(host.textContent).toBe("");

    viewport(768, 1024);
    act(() => root.render(<RotateNotice scale={0.6} />));
    expect(host.textContent).toBe("");
  });

  it("goes away by itself once the device is rotated", () => {
    viewport(375, 667);
    act(() => root.render(<RotateNotice scale={0.29} />));
    expect(host.textContent).not.toBe("");

    viewport(667, 375);
    act(() => root.render(<RotateNotice scale={0.5} />));
    expect(host.textContent).toBe("");
  });
});
