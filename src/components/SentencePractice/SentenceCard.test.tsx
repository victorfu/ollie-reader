import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SentenceCard } from "./SentenceCard";

vi.mock("../../hooks/useSpeechState", () => ({
  useSpeechState: () => ({ speak: vi.fn() }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const container = document.createElement("div");
const writeText = vi.fn();
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  writeText.mockReset();
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  root = createRoot(container);
  act(() => {
    root.render(
      ["First sentence.", "I’m ready,  are you?"].map((english, index) => (
        <SentenceCard
          key={index}
          sentence={{
            id: String(index), english, chinese: "翻譯", userId: "u", speechId: "s",
            createdAt: new Date(), updatedAt: new Date(),
          }}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          isProcessing={false}
          getWordDefinition={vi.fn()}
        />
      )),
    );
  });
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const buttons = () => container.querySelectorAll<HTMLButtonElement>(
  'button[aria-label="複製英文句子"]',
);

it("copies only the selected sentence, preserving punctuation and spacing", async () => {
  expect(buttons()).toHaveLength(2);
  await act(async () => buttons()[1].click());
  expect(writeText).toHaveBeenCalledExactlyOnceWith("I’m ready,  are you?");
  expect(container.textContent).toContain("已複製英文句子");
  act(() => vi.advanceTimersByTime(2500));
  expect(container.textContent).not.toContain("已複製英文句子");
});

it("reports denied clipboard access and allows a retry", async () => {
  writeText.mockRejectedValueOnce(new Error("Denied"));
  await act(async () => buttons()[0].click());
  expect(container.textContent).toContain("複製失敗");
  await act(async () => buttons()[0].click());
  expect(container.textContent).toContain("已複製英文句子");
});
