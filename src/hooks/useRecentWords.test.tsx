import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useRecentWords } from "./useRecentWords";
import { getUserVocabulary } from "../services/vocabularyService";
import { cachedWord, notifyAdded, vocabularyKey } from "../services/vocabularyCache";
import type { VocabularyWord } from "../types/vocabulary";

vi.mock("./useAuth", () => ({ useAuth: () => ({ user: { uid: "reader" } }) }));
vi.mock("../services/vocabularyService", () => ({ getUserVocabulary: vi.fn() }));

it("merges saves during the first fetch, warming the cache without another list read", async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const saved = { userId: "reader", id: "1", word: "apple" } as VocabularyWord;
  const previous = { userId: "reader", id: "2", word: "pear" } as VocabularyWord;
  let finish!: () => void;
  vi.mocked(getUserVocabulary).mockImplementation(() => new Promise(resolve => {
    finish = () => resolve({ words: [saved, previous], hasMore: false });
  }));
  function Probe() {
    return <div>{useRecentWords(true).map(w => w.word).join(",")}</div>;
  }
  const container = document.createElement("div");
  const mounted = createRoot(container);
  act(() => mounted.render(<Probe />));
  act(() => notifyAdded(saved));
  expect(container.textContent).toBe("apple");
  await act(async () => finish());
  expect(container.textContent).toBe("apple,pear");
  expect(cachedWord(vocabularyKey("reader", "Pear"))).toBe(previous);
  expect(getUserVocabulary).toHaveBeenCalledOnce();
  act(() => mounted.unmount());
});
