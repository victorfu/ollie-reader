import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { CopySentenceButton } from "./CopySentenceButton";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("reports denied clipboard access, then copies the exact text on retry", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  const writeText = vi.fn().mockRejectedValueOnce(new Error("Denied"));
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(<CopySentenceButton text="I’m ready,  are you?" />));
  await act(async () => host.querySelector("button")!.click());
  expect(host.textContent).toContain("複製失敗");
  await act(async () => host.querySelector("button")!.click());
  expect(writeText).toHaveBeenLastCalledWith("I’m ready,  are you?");
  expect(host.textContent).toContain("已複製英文句子");
  act(() => vi.advanceTimersByTime(2500));
  expect(host.textContent).not.toContain("已複製英文句子");
  act(() => root.unmount());
});
