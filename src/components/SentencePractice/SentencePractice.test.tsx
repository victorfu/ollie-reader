import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_SPEECH_NAME } from "../../types/sentencePractice";
import { SentencePractice } from "./SentencePractice";

const mocks = vi.hoisted(() => ({
  save: vi.fn(), speakAsync: vi.fn(), stopSpeaking: vi.fn(),
  id: "a", fullText: vi.fn(), writeText: vi.fn(), reorder: vi.fn(), hasMore: true,
  updateTitle: vi.fn(), title: undefined as string | undefined, name: "Speech", empty: false,
}));
vi.mock("../../hooks/useSpeeches", () => ({
  useSpeeches: () => ({
    speeches: [{ id: mocks.id, userId: "u", name: mocks.name, title: mocks.title }],
    updateTitle: mocks.updateTitle,
    currentSpeechId: mocks.id,
  }),
}));
vi.mock("../../hooks/useVocabulary", () => ({
  useVocabulary: () => ({ lookupOrAddWord: vi.fn() }), formatDefinitionsForDisplay: vi.fn(),
}));
vi.mock("../../hooks/useSentencePractice", () => ({
  useSentencePractice: () => ({
    sentences: (mocks.empty ? [] : ["First", "Last"]).map(english => ({
      english, userId: "u", speechId: mocks.id, id: mocks.id + english,
    })),
    saveSentence: mocks.save, hasMore: mocks.hasMore, setSentences: vi.fn(), reorderSentences: mocks.reorder,
  }),
}));
vi.mock("../../hooks/useSpeechState", () => ({ useSpeechState: () => ({ speakAsync: mocks.speakAsync, stopSpeaking: mocks.stopSpeaking }) }));
vi.mock("../../services/sentencePracticeService", () => ({ getFullSpeechText: mocks.fullText }));
vi.mock("../../services/speechDemo", () => ({ hasSpeechDemo: async () => false }));
vi.mock("../../services/translationClient", () => ({ generateTranslationText: vi.fn() }));

let root: Root;
const host = document.createElement("div");
const buttons = (name: string) => Array.from(host.querySelectorAll("button"))
  .filter(button => (button.getAttribute("aria-label") ?? button.textContent) === name);
const render = () => act(async () => root.render(<SentencePractice />));

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.resetAllMocks();
  mocks.id = "a";
  mocks.hasMore = true;
  mocks.title = undefined;
  mocks.name = "Speech";
  mocks.empty = false;
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: mocks.writeText } });
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  Reflect.deleteProperty(navigator, "clipboard");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});

it("locks other editors only until cancel or a version change", async () => {
  await render();
  act(() => buttons("編輯")[0].click());
  expect(host.querySelectorAll("li textarea")).toHaveLength(1);
  expect(buttons("編輯")[0].disabled).toBe(true);
  expect(buttons("下載 PDF")[0].disabled).toBe(true);
  mocks.id = "b";
  await render();
  expect(host.querySelector("li textarea")).toBeNull();
  expect(buttons("下載 PDF")[0].disabled).toBe(false);
  expect(buttons("跟讀")[0].disabled).toBe(false);
});

it("copies the entire paginated script and reports a failed clipboard write", async () => {
  mocks.fullText.mockResolvedValue("First\nLast\nMore");
  await render();
  await act(async () => buttons("複製全部")[0].click());
  expect(mocks.fullText).toHaveBeenCalledWith("u", "a");
  expect(mocks.writeText).toHaveBeenCalledWith("Speech\n\nFirst\nLast\nMore");
  mocks.hasMore = false;
  mocks.writeText.mockRejectedValueOnce(new Error("denied"));
  await render();
  await act(async () => buttons("複製全部")[0].click());
  expect(mocks.writeText).toHaveBeenLastCalledWith("Speech\n\nFirst\nLast");
  expect(host.textContent).toContain("無法複製完整講稿");
});

it.each([
  { name: "2026 市賽", title: "My Talk", copied: "My Talk\n\nFirst\nLast" },
  { name: "2026 市賽", title: undefined, copied: "2026 市賽\n\nFirst\nLast" },
  { name: DEFAULT_SPEECH_NAME, title: undefined, copied: "First\nLast" },
])("puts the heading above the copied script ($name, $title)", async ({ name, title, copied }) => {
  Object.assign(mocks, { name, title, hasMore: false });
  await render();
  await act(async () => buttons("複製全部")[0].click());
  expect(mocks.writeText).toHaveBeenCalledExactlyOnceWith(copied);
});

it("tucks occasional actions into a menu that Escape and finished work close", async () => {
  mocks.hasMore = false;
  mocks.writeText.mockResolvedValue(undefined);
  document.body.append(host);
  try {
    await render();
    const trigger = buttons("更多講稿動作")[0];
    const menu = host.querySelector<HTMLElement>('[role="group"][aria-label="更多講稿動作"]')!;
    expect(Array.from(menu.querySelectorAll("button"), item => item.textContent)).toEqual(["設定標題", "複製標題", "複製全部", "下載 PDF", "清除全部"]);
    expect(menu.hidden).toBe(true);
    act(() => trigger.click());
    expect(menu.hidden).toBe(false);
    act(() => {
      buttons("複製全部")[0].focus();
      buttons("複製全部")[0].dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    act(() => trigger.click());
    await act(async () => buttons("複製全部")[0].click());
    expect(menu.hidden).toBe(true);
    act(() => trigger.click());
    act(() => { document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    expect(menu.hidden).toBe(true);
  } finally {
    host.remove();
  }
});

it("edits the title from the menu and hands focus back to it", async () => {
  mocks.updateTitle.mockResolvedValue(undefined);
  mocks.title = "My Talk";
  document.body.append(host);
  try {
    await render();
    const trigger = buttons("更多講稿動作")[0];
    const field = () => host.querySelector<HTMLInputElement>('input[aria-label="講稿標題"]');
    act(() => trigger.click());
    act(() => { buttons("編輯標題")[0].focus(); buttons("編輯標題")[0].click(); });
    expect(field()?.value).toBe("My Talk");
    expect(document.activeElement).toBe(field());
    expect(trigger.ariaExpanded).toBe("false");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), "New Talk");
      field()!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      field()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    expect(mocks.updateTitle).toHaveBeenCalledExactlyOnceWith("a", "New Talk");
    expect(field()).toBeNull();
    expect(document.activeElement).toBe(trigger);

    act(() => buttons("編輯標題")[0].click());
    mocks.id = "b";
    await render();
    expect(field()).toBeNull();
    mocks.id = "a";
    await render();
    expect(field()).toBeNull();
  } finally {
    host.remove();
  }
});

it("copies the shown title and reports a failed clipboard write", async () => {
  mocks.title = "My Talk";
  await render();
  await act(async () => buttons("複製標題")[0].click());
  expect(mocks.writeText).toHaveBeenLastCalledWith("My Talk");
  expect(host.textContent).toContain("已複製標題");
  mocks.title = undefined;
  mocks.writeText.mockRejectedValueOnce(new Error("denied"));
  await render();
  await act(async () => buttons("複製標題")[0].click());
  expect(mocks.writeText).toHaveBeenLastCalledWith("Speech");
  expect(host.textContent).toContain("複製失敗");
});

it("still offers the title actions before any sentence is added", async () => {
  mocks.empty = true;
  await render();
  const menu = host.querySelector('[role="group"][aria-label="更多講稿動作"]')!;
  expect(Array.from(menu.querySelectorAll("button"), item => item.textContent)).toEqual(["設定標題", "複製標題"]);
});

it("ignores a late full text result from a previous version", async () => {
  let resolve!: (text: string) => void;
  mocks.fullText.mockReturnValue(new Promise<string>(done => { resolve = done; }));
  await render();
  act(() => buttons("複製全部")[0].click());
  mocks.id = "b";
  await render();
  await act(async () => resolve("old version"));
  expect(mocks.writeText).not.toHaveBeenCalled();
});

it("persists a keyboard reorder in the same order as a drag", async () => {
  mocks.reorder.mockResolvedValue({ success: true });
  await render();
  await act(async () => {
    host.querySelector("[aria-keyshortcuts]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  expect(mocks.reorder.mock.calls[0][0].map((line: { english: string }) => line.english)).toEqual(["Last", "First"]);
});

it("passes the selected anchor only for insertion, preserving the floating add action", async () => {
  mocks.save.mockResolvedValue({ success: true });
  await render();
  const submit = async () => {
    const textarea = host.querySelector<HTMLTextAreaElement>("dialog[open] textarea")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "Hello");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    });
  };
  act(() => buttons("在下方新增句子")[1].click());
  expect(host.querySelector("dialog[open] blockquote")?.textContent).toBe("Last");
  await submit();
  expect(mocks.save).toHaveBeenCalledWith("Hello", expect.any(Function), "aLast");
  act(() => buttons("新增句子")[0].click());
  expect(host.querySelector("dialog[open] blockquote")).toBeNull();
  await submit();
  expect(mocks.save).toHaveBeenLastCalledWith("Hello", expect.any(Function), undefined);
});

it("enters the sequential player at the selected row without playing the first", async () => {
  mocks.hasMore = false;
  mocks.speakAsync.mockReturnValue(new Promise(() => {}));
  await render();
  act(() => buttons("從這句開始播放")[1].click());
  expect(mocks.speakAsync).toHaveBeenCalledExactlyOnceWith("Last", expect.any(Object));
  expect(host.querySelector("dialog[open]")?.textContent).toContain("2 / 2");
});

it("explains on demand that this page always uses the OpenAI voice", async () => {
  await render();
  const info = host.querySelector<HTMLElement>('[role="group"][aria-label="語音說明"]')!;
  expect(info.hidden).toBe(true);
  act(() => buttons("語音說明")[0].click());
  expect(info.hidden).toBe(false);
  expect(info.textContent).toContain("不受設定裡的語音引擎影響");
});
