import { beforeEach, expect, it, vi } from "vitest";
import { lookupWord, prefetchWord, type SaveWord } from "./wordLookup";
import { invalidateWord, resetVocabularyCache } from "./vocabularyCache";
import { addVocabularyWord, checkWordExists } from "./vocabularyService";
import { generateWordDetails } from "./aiService";

vi.mock("./vocabularyService", () => ({ addVocabularyWord: vi.fn(), checkWordExists: vi.fn() }));
vi.mock("./aiService", () => ({ generateWordDetails: vi.fn() }));

const signal = () => new AbortController().signal;
const find = (text = "pear", uid = "a") => lookupWord(uid, text, {}, signal());
const details = {
  definitions: [{ definitionChinese: "梨", partOfSpeech: "noun", definition: "a fruit" }],
  examples: [{ sentence: "Eat a pear." }],
};
beforeEach(() => {
  resetVocabularyCache();
  vi.resetAllMocks();
  vi.mocked(checkWordExists).mockResolvedValue(null);
  vi.mocked(generateWordDetails).mockResolvedValue(details);
  vi.mocked(addVocabularyWord).mockResolvedValue({ created: true, id: "p" });
});

it("coalesces normalized lookups and isolates saved entries by account, revision and TTL", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(100);
  try {
    await Promise.all([find(), find("PEAR")]);
    expect((await find(" Pear ")).isNew).toBe(false);
    expect(checkWordExists).toHaveBeenCalledTimes(1);
    expect(generateWordDetails).toHaveBeenCalledTimes(1);
    expect(addVocabularyWord).toHaveBeenCalledTimes(1);
    await find("pear", "b");
    invalidateWord("p");
    await find();
    now.mockReturnValue(100 + 30 * 60_000);
    await find();
    resetVocabularyCache();
    await find();
    expect(checkWordExists).toHaveBeenCalledTimes(5);
  } finally {
    now.mockRestore();
  }
});

it("keeps a shared lookup alive when one reader cancels", async () => {
  const controller = new AbortController();
  const first = lookupWord("a", "pear", {}, controller.signal);
  const second = find();
  controller.abort();
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  expect((await second).existingWord.id).toBe("p");
  expect(generateWordDetails).toHaveBeenCalledTimes(1);
});

it("shows the draft before saving and retries without generating or looking up again", async () => {
  const ready = vi.fn();
  vi.mocked(addVocabularyWord).mockImplementationOnce(async () => {
    expect(ready).toHaveBeenCalledOnce();
    throw new Error("offline");
  });
  await expect(lookupWord("a", "pear", {}, signal(), { ready, preview: vi.fn() })).rejects.toThrow("offline");
  const retry: SaveWord = ready.mock.calls[0][1];
  await Promise.all([retry(), retry()]);
  expect((await find()).existingWord.id).toBe("p");
  expect(addVocabularyWord).toHaveBeenCalledTimes(2);
  expect(generateWordDetails).toHaveBeenCalledOnce();
  expect(checkWordExists).toHaveBeenCalledOnce();
});

it("does not save a preview when cancelled or signed out", async () => {
  vi.mocked(generateWordDetails).mockImplementation(async () => {
    resetVocabularyCache();
    return details;
  });
  await expect(find()).rejects.toMatchObject({ name: "AbortError" });
  expect(addVocabularyWord).not.toHaveBeenCalled();
});

it("keeps saving and shares the pending draft after the first reader closes", async () => {
  const controller = new AbortController();
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  vi.mocked(addVocabularyWord).mockImplementationOnce(async () => {
    await pending;
    return { created: true, id: "p" };
  });
  const ready = vi.fn(() => controller.abort());
  const first = lookupWord("a", "pear", {}, controller.signal, { ready, preview: vi.fn() });
  await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());
  const secondReady = vi.fn();
  const second = lookupWord("a", "pear", {}, signal(), { ready: secondReady, preview: vi.fn() });
  expect(secondReady).toHaveBeenCalledOnce();
  finish();
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  expect((await second).existingWord.id).toBe("p");
  expect(addVocabularyWord).toHaveBeenCalledOnce();
});

it("claims an in-flight read before the PDF clears selection, without early AI or writes", async () => {
  let finish!: () => void;
  vi.mocked(checkWordExists).mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve(null);
  }));
  const release = prefetchWord("a", "Pear");
  expect(checkWordExists).toHaveBeenCalledOnce();
  expect(generateWordDetails).not.toHaveBeenCalled();
  expect(addVocabularyWord).not.toHaveBeenCalled();
  const result = find();
  release?.();
  expect(vi.mocked(checkWordExists).mock.calls[0][2]?.signal.aborted).toBe(false);
  finish();
  await result;
  expect(checkWordExists).toHaveBeenCalledOnce();
  expect(generateWordDetails).toHaveBeenCalledOnce();
  expect(prefetchWord("a", "pear")).toBeUndefined();
  expect(checkWordExists).toHaveBeenCalledOnce();
});

it("reuses a finished book hit without generating or saving anything", async () => {
  const saved = { ...details, word: "pear", id: "p", userId: "a", tags: [], synonyms: [],
    antonyms: [], reviewCount: 0, createdAt: new Date(), updatedAt: new Date() };
  vi.mocked(checkWordExists).mockResolvedValueOnce(saved);
  prefetchWord("a", "pear");
  await vi.mocked(checkWordExists).mock.results[0].value;
  expect((await find()).existingWord).toBe(saved);
  expect(checkWordExists).toHaveBeenCalledOnce();
  expect(generateWordDetails).not.toHaveBeenCalled();
  expect(addVocabularyWord).not.toHaveBeenCalled();
});

it.each(["cancel", "edit", "logout", "expired", "error", "other account"])(
  "falls back to a fresh lookup after %s", async reason => {
    const now = vi.spyOn(Date, "now").mockReturnValue(100);
    try {
      if (reason === "error") vi.mocked(checkWordExists).mockRejectedValueOnce(new Error("offline"));
      const release = prefetchWord("a", "pear");
      if (reason === "cancel") release?.();
      if (reason === "edit") invalidateWord("p");
      if (reason === "logout") resetVocabularyCache();
      if (reason === "expired") now.mockReturnValue(5101);
      await find("pear", reason === "other account" ? "b" : "a");
      release?.();
      expect(checkWordExists).toHaveBeenCalledTimes(2);
      expect(generateWordDetails).toHaveBeenCalledOnce();
    } finally {
      now.mockRestore();
    }
  },
);
