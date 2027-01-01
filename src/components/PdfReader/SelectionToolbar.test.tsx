import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SelectionToolbar } from "./SelectionToolbar";

let host: HTMLDivElement;
let root: Root;

function renderToolbar(selectedText: string): void {
  act(() => {
    root.render(
      <SelectionToolbar
        selectedText={selectedText}
        onSpeak={vi.fn()}
        onTranslate={vi.fn()}
        onClear={vi.fn()}
        onAddToVocabulary={vi.fn()}
      />,
    );
  });
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("SelectionToolbar lookup actions", () => {
  it("offers lookup for a complete word with an internal hyphen", () => {
    renderToolbar("re-enter");

    expect(host.querySelector('[aria-label="查詢選取單字"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="翻譯選取文字"]')).toBeNull();
  });

  it("treats punctuation-wrapped text as a translation selection", () => {
    renderToolbar("hello,");

    expect(host.querySelector('[aria-label="查詢選取單字"]')).toBeNull();
    expect(host.querySelector('[aria-label="翻譯選取文字"]')).not.toBeNull();
  });
});

it("keeps long definitions intact and limits the language hint to the current selection", () => {
  const zh = "「完美的」就是說一個東西完全正確，一點點錯誤都沒有，好到不能再好了！";
  const lookup = vi.fn();
  function render(word: string, showChinese = false) {
    act(() => root.render(
      <SelectionToolbar selectedText={word} showChinese={showChinese}
        saved={{ word, definitions: [{ partOfSpeech: "adj", definition: "without mistakes", definitionChinese: zh }] } as import("../../types/vocabulary").VocabularyWord}
        onSpeak={vi.fn()} onTranslate={vi.fn()} onClear={vi.fn()} onAddToVocabulary={lookup} />,
    ));
  }
  render("perfect");
  expect(host.textContent).not.toContain(zh);
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="這次看中文提示"]')!.click());
  expect(host.querySelector('[role="status"]')?.textContent).toContain(zh);
  expect(host.querySelector(".line-clamp-2")).toBeNull();
  expect(lookup).not.toHaveBeenCalled();
  render("flawless");
  expect(host.textContent).not.toContain(zh);
  render("perfect", true);
  expect(host.textContent).toContain(zh);
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="這次看英文解釋"]')!.click());
  expect(host.textContent).not.toContain(zh);
  render("flawless", true);
  expect(host.textContent).toContain(zh);
});

it("offers colours and removal only inside a highlight", () => {
  const marks = { onRecolor: vi.fn(), onNote: vi.fn(), onRemove: vi.fn() };
  const render = (active: "green" | null) => act(() => root.render(
    <SelectionToolbar selectedText="orbit" onSpeak={vi.fn()} onTranslate={vi.fn()} onClear={vi.fn()} marks={{ ...marks, active }} />,
  ));
  const press = (label: string) => act(() => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click());
  render(null);
  expect(host.querySelector('[aria-label="粉紅色"]')).toBeNull();
  render("green");
  expect(host.querySelector('[aria-label="綠色"]')?.getAttribute("aria-pressed")).toBe("true");
  press("粉紅色");
  expect(marks.onRecolor).toHaveBeenLastCalledWith("pink");
  press("刪除螢光和筆記");
  expect(marks.onRemove).toHaveBeenCalledOnce();
});
