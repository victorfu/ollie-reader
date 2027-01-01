import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useWordBookLookup } from "./useWordBookLookup";

const mocks = vi.hoisted(() => ({
  lookupOrAddWord: vi.fn(), lookUpText: vi.fn(), addTranslatedSentence: vi.fn(),
}));
vi.mock("./useAuth", () => ({ useAuth: () => ({ user: { uid: "u" } }) }));
vi.mock("./useVocabulary", () => ({ useVocabulary: () => mocks, formatDefinitionsForDisplay: () => "" }));
vi.mock("./useSentenceTranslation", () => ({ useSentenceTranslation: () => mocks }));
vi.mock("../services/textLookup", () => ({ lookUpText: mocks.lookUpText }));

let root: Root;
let book: ReturnType<typeof useWordBookLookup>;
function Probe() {
  const value = useWordBookLookup();
  useEffect(() => { book = value; });
  return null;
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.resetAllMocks();
  root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe />));
});
afterEach(() => act(() => root.unmount()));

it("sends single words and longer text to the word book, and rejects text without English", async () => {
  mocks.lookupOrAddWord.mockReturnValue(new Promise(() => {}));
  mocks.lookUpText.mockResolvedValue({ status: "added", item: { kind: "word", word: { word: "give up" } } });
  const source = { sourcePdfName: "a.pdf" };
  await act(async () => { book.lookUp("apple.", source); });
  expect(mocks.lookupOrAddWord.mock.calls[0].slice(0, 2)).toEqual(["apple", source]);
  await act(async () => { book.lookUp("give up", source); });
  expect(mocks.lookUpText).toHaveBeenCalledWith("give up", expect.any(AbortSignal), expect.anything(), source);
  expect(book.lookups[0]).toMatchObject({ type: "word", status: "success", isNew: true });
  expect(book.lookUp("你好 2026")).toBe("not_english");
  expect(mocks.lookupOrAddWord).toHaveBeenCalledOnce();
});

it("shows a sentence with its key words, and retries only the save when that failed", async () => {
  const unsaved = { english: "I like fruit.", chinese: "我喜歡水果。", keyWords: [{ word: "fruit", meaning: "水果" }] };
  mocks.lookUpText.mockResolvedValueOnce({ status: "failed", unsaved });
  mocks.addTranslatedSentence.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "s" });
  await act(async () => { book.lookUp("I like fruit."); });
  expect(book.lookups[0]).toMatchObject({
    status: "success", result: unsaved.chinese, keyWords: unsaved.keyWords, saveStatus: "failed",
  });
  await act(async () => book.lookups[0].retrySave!());
  expect(book.lookups[0].saveStatus).toBe("failed");
  await act(async () => book.lookups[0].retrySave!());
  expect(book.lookups[0]).toMatchObject({ saveStatus: undefined, isNew: true });
  expect(mocks.lookUpText).toHaveBeenCalledOnce();
});

it("reports a failed lookup", async () => {
  mocks.lookUpText.mockResolvedValueOnce({ status: "failed", message: "壞了" });
  await act(async () => { book.lookUp("give up"); });
  expect(book.lookups[0]).toMatchObject({ status: "error", error: "壞了" });
});
