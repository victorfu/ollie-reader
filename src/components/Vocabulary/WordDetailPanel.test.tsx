import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VocabularyWord } from "../../types/vocabulary";
import type { CefrInfo } from "../../types/wordPractice";

vi.mock("../../hooks/useSettings", () => ({
  useSettings: () => ({
    showChineseTranslation: false,
    updateShowChineseTranslation: vi.fn(),
  }),
}));
vi.mock("../../hooks/useSpeechState", () => ({
  useSpeechState: () => ({ speak: vi.fn() }),
}));

import { WordDetail } from "./WordDetail";
import { WordDetailPanel } from "./WordDetailPanel";

const WORD: VocabularyWord = {
  id: "vocab-1",
  word: "river",
  userId: "user-1",
  definitions: [{ partOfSpeech: "noun", definition: "a large stream of water" }],
  examples: [],
  synonyms: [],
  antonyms: [],
  tags: [],
  createdAt: new Date(0),
  updatedAt: new Date(0),
  reviewCount: 0,
};

const handlers = {
  onUpdateWord: vi.fn(),
  onRegenerateWordDetails: vi.fn(),
};

let root: Root | null;
let host: HTMLDivElement | null;

async function render(element: React.ReactElement) {
  root = createRoot(host as HTMLDivElement);
  await act(async () => {
    root?.render(element);
  });
  return host as HTMLDivElement;
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
    .IS_REACT_ACT_ENVIRONMENT = true;
  root = null;
  host = document.createElement("div");
  document.body.appendChild(host);
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  host?.remove();
});

describe("WordDetailPanel CEFR badge", () => {
  it("shows the badge next to the word heading", async () => {
    const cefr: CefrInfo = { level: "B1", source: "list" };
    const view = await render(<WordDetailPanel word={WORD} cefr={cefr} {...handlers} />);

    const heading = view.querySelector("h2");
    expect(heading?.textContent).toBe("river");
    expect(heading?.nextElementSibling?.getAttribute("aria-label")).toBe("CEFR B1");
  });

  it("shows no badge when the word has no level", async () => {
    const withNull = await render(<WordDetailPanel word={WORD} cefr={null} {...handlers} />);
    expect(withNull.querySelector('[aria-label^="CEFR"]')).toBeNull();
    act(() => root?.unmount());
    root = null;

    const withoutProp = await render(<WordDetailPanel word={WORD} {...handlers} />);
    expect(withoutProp.querySelector('[aria-label^="CEFR"]')).toBeNull();
  });
});

describe("WordDetailPanel tag editor", () => {
  it("adds the tag only after IME confirmation", async () => {
    const view = await render(<WordDetailPanel word={WORD} {...handlers} />);
    const edit = Array.from(view.querySelectorAll("button")).find(b => b.textContent === "編輯標籤")!;
    await act(async () => edit.click());
    const input = view.querySelector<HTMLInputElement>('input[type="text"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "河流");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const enter = (options: KeyboardEventInit) => act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, ...options }));
    });
    await enter({ isComposing: true });
    expect(input.value).toBe("河流");
    await enter({ keyCode: 229 });
    expect(input.value).toBe("河流");
    await enter({});
    expect(input.value).toBe("");
    expect(view.textContent).toContain("河流");
  });

  it("tells the parent when the tag editor opens", async () => {
    const onTagEditorOpen = vi.fn();
    const view = await render(
      <WordDetailPanel
        word={WORD}
        onTagEditorOpen={onTagEditorOpen}
        {...handlers}
      />,
    );
    expect(onTagEditorOpen).not.toHaveBeenCalled();

    const editButton = Array.from(view.querySelectorAll("button")).find(
      (button) => button.textContent === "編輯標籤",
    );
    await act(async () => {
      editButton?.click();
    });

    expect(onTagEditorOpen).toHaveBeenCalledTimes(1);
  });
});

describe("WordDetail CEFR badge", () => {
  it("passes the level on to the panel in the sheet", async () => {
    const view = await render(
      <WordDetail
        word={WORD}
        cefr={{ level: "B2", source: "ai" }}
        onClose={vi.fn()}
        {...handlers}
      />,
    );

    expect(view.querySelector('[aria-label="CEFR 估計 B2"]')?.textContent).toBe("≈B2");
  });
});

it("pairs each meaning with its own example and only reveals the chosen hint", async () => {
  const word = { ...WORD,
    definitions: [
      { partOfSpeech: "noun", definition: "a book", definitionChinese: "書籍" },
      { partOfSpeech: "verb", definition: "to reserve", definitionChinese: "預約" },
    ],
    examples: [
      { sentence: "Read a book.", translation: "讀一本書。" },
      { sentence: "Book a flight.", translation: "預約航班。" },
    ],
  };
  const view = await render(<WordDetailPanel word={word} {...handlers} />);
  const rows = view.querySelectorAll("li");
  expect(rows[0].textContent).toContain("Read a book.");
  expect(rows[1].textContent).toContain("Book a flight.");
  expect(view.textContent).not.toContain("預約航班");
  act(() => rows[1].querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
  expect(rows[1].textContent).toContain("預約航班");
  expect(rows[0].textContent).not.toContain("書籍");
});
