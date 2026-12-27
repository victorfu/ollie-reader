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
          onPlay={vi.fn()}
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

const more = () => container.querySelectorAll<HTMLButtonElement>('button[aria-label="更多動作"]');
const actions = (index: number) => more()[index].parentElement!.querySelector('[role="group"]')!;

it("keeps touch actions behind one button until it is opened", async () => {
  expect(more()).toHaveLength(2);
  expect(more()[0].getAttribute("aria-expanded")).toBe("false");
  expect(actions(0).className).toContain("pointer-coarse:hidden");
  expect(actions(0).querySelectorAll("button")).toHaveLength(3);

  await act(async () => more()[0].click());
  expect(more()[0].getAttribute("aria-expanded")).toBe("true");
  expect(actions(0).className).not.toContain("pointer-coarse:hidden");
  expect(more()[1].getAttribute("aria-expanded")).toBe("false");

  await act(async () => {
    actions(0).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  expect(more()[0].getAttribute("aria-expanded")).toBe("false");
});

it("keeps the touch menu open to confirm a copy and closes it on an outside tap", async () => {
  await act(async () => more()[0].click());
  await act(async () => buttons()[0].click());
  expect(more()[0].getAttribute("aria-expanded")).toBe("true");
  expect(container.textContent).toContain("已複製英文句子");
  await act(async () => {
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  expect(more()[0].getAttribute("aria-expanded")).toBe("false");
});

it("reveals mouse actions on hover or keyboard focus only", () => {
  const card = more()[0].closest(".group")!;
  expect(card).not.toBeNull();
  expect(actions(0).className).toContain("pointer-fine:opacity-0");
  expect(actions(0).className).toContain("pointer-fine:group-hover:opacity-100");
  expect(actions(0).className).toContain("pointer-fine:focus-within:opacity-100");
  expect(more()[0].className).toContain("pointer-fine:hidden");
});

it("hides the Chinese translation unless it is switched on", () => {
  const card = (showChinese?: boolean) => (
    <SentenceCard
      sentence={{
        id: "x", english: "Good morning.", chinese: "早安。", userId: "u", speechId: "s",
        createdAt: new Date(), updatedAt: new Date(),
      }}
      showChinese={showChinese}
      onPlay={vi.fn()}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
      isProcessing={false}
      getWordDefinition={vi.fn()}
    />
  );
  act(() => root.render(card()));
  expect(container.textContent).toContain("Good morning.");
  expect(container.textContent).not.toContain("早安。");
  act(() => root.render(card(true)));
  expect(container.textContent).toContain("早安。");
});

it("defers deletion for five seconds, supports undo and cancels on unmount", async () => {
  const onDelete = vi.fn().mockResolvedValue({ success: true });
  const render = (id: string) => act(() => root.render(
    <SentenceCard key={id} sentence={{
      id, english: "Hello", chinese: "", userId: "u", speechId: "s",
      createdAt: new Date(), updatedAt: new Date(),
    }} onPlay={vi.fn()} onEdit={vi.fn()} onDelete={onDelete}
      isProcessing={false} getWordDefinition={vi.fn()} />,
  ));
  const remove = () => act(() => container.querySelector<HTMLButtonElement>('button[aria-label="刪除"]')!.click());
  render("a");
  remove();
  act(() => vi.advanceTimersByTime(4999));
  expect(onDelete).not.toHaveBeenCalled();
  act(() => container.querySelector("button")!.click());
  act(() => vi.advanceTimersByTime(5000));
  expect(onDelete).not.toHaveBeenCalled();
  remove();
  render("b");
  act(() => vi.advanceTimersByTime(5000));
  expect(onDelete).not.toHaveBeenCalled();
  remove();
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(onDelete).toHaveBeenCalledExactlyOnceWith("b");
});
