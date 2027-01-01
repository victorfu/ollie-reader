import type { useSentenceTranslation } from "../hooks/useSentenceTranslation";
import type { useVocabulary } from "../hooks/useVocabulary";
import type { SentenceKeyWord } from "../types/sentenceTranslation";
import type { VocabularyWord } from "../types/vocabulary";
import type { FeedItem } from "../utils/unifiedFeed";
import { findExactFeedItem, stripEdgePunctuation } from "../utils/vocabularySearch";
import { smartLookup } from "./aiService";

export type LookupSource = Pick<VocabularyWord, "sourceContext" | "sourcePdfName" | "sourcePage">;

/** The word book operations a lookup reads from and saves to. */
export type WordBook =
  Pick<ReturnType<typeof useVocabulary>, "findExistingWord" | "addWordFromDetails"> &
  Pick<ReturnType<typeof useSentenceTranslation>, "findExistingSentence" | "searchSentences" | "addTranslatedSentence">;

export type TextLookup =
  | { status: "added" | "existing"; item: FeedItem }
  | { status: "aborted" }
  | {
      status: "failed";
      message?: string;
      /** Translated, but not saved to the book. */
      unsaved?: { english: string; chinese: string; keyWords: SentenceKeyWord[] };
    };

/**
 * Look up a phrase or sentence the same way everywhere: anything already in the
 * book is returned without calling AI. Otherwise AI decides whether it is a
 * phrase (saved as a word) or a sentence (translated and saved).
 * Single words go through `lookupWord` instead.
 */
export async function lookUpText(
  text: string, signal: AbortSignal, book: WordBook, source?: LookupSource,
): Promise<TextLookup> {
  const aborted = { status: "aborted" } as const;
  const stripped = stripEdgePunctuation(text);

  const existingWord = await book.findExistingWord(stripped);
  if (signal.aborted) return aborted;
  if (existingWord) return { status: "existing", item: { kind: "word", word: existingWord } };

  // Sentences keep their punctuation, so the exact lookup misses a saved
  // copy typed with different punctuation; the searchable copy of the book
  // catches that before AI is asked again.
  const english = text.trim().replace(/\s+/g, " ");
  const existingSentence = await book.findExistingSentence(english);
  if (signal.aborted) return aborted;
  if (existingSentence) {
    return { status: "existing", item: { kind: "sentence", sentence: existingSentence } };
  }
  const lookalike = findExactFeedItem(
    (await book.searchSentences(stripped)).map(sentence => ({ kind: "sentence", sentence })),
    english,
  );
  if (signal.aborted) return aborted;
  if (lookalike) return { status: "existing", item: lookalike };

  const result = await smartLookup(english, signal);
  if (signal.aborted) return aborted;
  if (!result) return { status: "failed" };

  if (result.kind === "word") {
    const added = await book.addWordFromDetails(stripped, result.details, source);
    if (signal.aborted) return aborted;
    if (!added.success || !added.word) return { status: "failed", message: added.message };
    return { status: added.existing ? "existing" : "added", item: { kind: "word", word: added.word } };
  }

  const { chinese, keyWords } = result;
  const sentence = await book.addTranslatedSentence(english, chinese, keyWords, source?.sourcePdfName);
  if (signal.aborted) return aborted;
  if (!sentence) return { status: "failed", unsaved: { english, chinese, keyWords } };
  return { status: "added", item: { kind: "sentence", sentence } };
}
