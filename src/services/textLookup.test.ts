import { beforeEach, expect, it, vi } from "vitest";
import { lookUpText, type WordBook } from "./textLookup";

const ai = vi.hoisted(() => ({ smartLookup: vi.fn() }));
vi.mock("./aiService", () => ai);

const book = {
  findExistingWord: vi.fn(), addWordFromDetails: vi.fn(),
  findExistingSentence: vi.fn(), searchSentences: vi.fn(), addTranslatedSentence: vi.fn(),
};
const look = (text: string, signal = new AbortController().signal) =>
  lookUpText(text, signal, book as unknown as WordBook, { sourcePdfName: "a.pdf" });
const sentence = { id: "s", english: "I like fruit.", chinese: "我喜歡水果。", createdAt: new Date() };

beforeEach(() => {
  vi.resetAllMocks();
  book.searchSentences.mockResolvedValue([]);
});

it("returns anything already in the book without calling AI", async () => {
  book.findExistingWord.mockResolvedValueOnce({ word: "give up" });
  expect(await look("Give up!")).toMatchObject({ status: "existing", item: { kind: "word" } });
  expect(book.findExistingWord).toHaveBeenCalledWith("Give up");
  book.findExistingSentence.mockResolvedValueOnce(sentence);
  expect(await look("I like  fruit.")).toMatchObject({ status: "existing", item: { sentence } });
  expect(book.findExistingSentence).toHaveBeenCalledWith("I like fruit.");
  book.searchSentences.mockResolvedValueOnce([sentence]);
  expect(await look("i like fruit")).toMatchObject({ status: "existing", item: { sentence } });
  expect(ai.smartLookup).not.toHaveBeenCalled();
});

it("saves a phrase as a word and a sentence with its key words, keeping the source", async () => {
  const details = { definitions: [], examples: [] };
  ai.smartLookup.mockResolvedValueOnce({ kind: "word", details });
  book.addWordFromDetails.mockResolvedValue({ success: true, word: { word: "give up" } });
  expect(await look("give up")).toMatchObject({ status: "added", item: { kind: "word" } });
  expect(book.addWordFromDetails).toHaveBeenCalledWith("give up", details, { sourcePdfName: "a.pdf" });

  const keyWords = [{ word: "fruit", meaning: "水果" }];
  ai.smartLookup.mockResolvedValueOnce({ kind: "sentence", chinese: "我喜歡水果。", keyWords });
  book.addTranslatedSentence.mockResolvedValueOnce(sentence);
  expect(await look("I like fruit.")).toMatchObject({ status: "added", item: { sentence } });
  expect(book.addTranslatedSentence).toHaveBeenCalledWith("I like fruit.", "我喜歡水果。", keyWords, "a.pdf");
});

it("keeps a translation that could not be saved, and saves nothing once cancelled", async () => {
  ai.smartLookup.mockResolvedValue({ kind: "sentence", chinese: "譯文", keyWords: [] });
  book.addTranslatedSentence.mockResolvedValue(null);
  expect(await look("A b.")).toEqual({
    status: "failed", unsaved: { english: "A b.", chinese: "譯文", keyWords: [] },
  });
  const controller = new AbortController();
  ai.smartLookup.mockImplementationOnce(async () => { controller.abort(); return { kind: "sentence" }; });
  expect(await look("C d.", controller.signal)).toEqual({ status: "aborted" });
  expect(book.addTranslatedSentence).toHaveBeenCalledOnce();
});
