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
const onCopy = vi.fn();
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  onCopy.mockReset();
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
          onCopy={() => onCopy(index)}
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
  vi.useRealTimers();
});

const more = () => container.querySelectorAll<HTMLButtonElement>('button[aria-label="更多動作"]');
const actions = (index: number) => more()[index].parentElement!.querySelector<HTMLElement>('[role="group"]')!;
const item = (name: string, index = 0) =>
  [...actions(index).querySelectorAll("button")].find(button => button.textContent === name);

it("keeps every action except play behind one menu until it is opened", () => {
  expect(more()).toHaveLength(2);
  expect(actions(0).hidden).toBe(true);

  act(() => more()[0].click());
  expect(more()[0].getAttribute("aria-expanded")).toBe("true");
  expect(actions(0).hidden).toBe(false);
  expect(actions(1).hidden).toBe(true);

  act(() => {
    actions(0).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  expect(actions(0).hidden).toBe(true);
  act(() => more()[0].click());
  act(() => { document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
  expect(actions(0).hidden).toBe(true);
});

it("reveals the menu button on hover, keyboard focus or while open, for mouse users only", () => {
  const classes = more()[0].parentElement!.parentElement!.classList;
  expect(more()[0].closest(".group")).not.toBeNull();
  expect(classes).not.toContain("opacity-0");
  for (const name of ["opacity-0", "group-hover:opacity-100", "has-[:focus-visible]:opacity-100", "has-[[aria-expanded=true]]:opacity-100"]) {
    expect(classes).toContain("pointer-fine:" + name);
  }
});

it("copies only the selected sentence and closes the menu", () => {
  act(() => more()[1].click());
  act(() => item("複製英文句子", 1)!.click());
  expect(onCopy.mock.calls).toEqual([[1]]);
  expect(actions(1).hidden).toBe(true);
});

it("offers regeneration only when supported and blocks it while audio is pending", () => {
  expect(item("強制重新產生語音")).toBeUndefined();
  const onRegenerate = vi.fn();
  const render = (phase?: "generating") => act(() => root.render(
    <SentenceCard sentence={{
      id: "x", english: "Hello", chinese: "", userId: "u", speechId: "s",
      createdAt: new Date(), updatedAt: new Date(),
    }} phase={phase} onRegenerate={onRegenerate} onCopy={vi.fn()} onPlay={vi.fn()} onEdit={vi.fn()}
      onDelete={vi.fn()} isProcessing={false} getWordDefinition={vi.fn()} />,
  ));
  render();
  act(() => item("強制重新產生語音")!.click());
  expect(onRegenerate).toHaveBeenCalledOnce();
  render("generating");
  expect(item("強制重新產生語音")!.disabled).toBe(true);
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
      onCopy={vi.fn()}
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
    }} onPlay={vi.fn()} onCopy={vi.fn()} onEdit={vi.fn()} onDelete={onDelete}
      isProcessing={false} getWordDefinition={vi.fn()} />,
  ));
  const remove = () => act(() => item("刪除")!.click());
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
