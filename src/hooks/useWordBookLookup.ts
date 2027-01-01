import { lookUpText, type LookupSource } from "../services/textLookup";
import { stripEdgePunctuation } from "../utils/vocabularySearch";
import { useAuth } from "./useAuth";
import { useLookupQueue, type LookupItem } from "./useLookupQueue";
import { useSentenceTranslation } from "./useSentenceTranslation";
import { formatDefinitionsForDisplay, useVocabulary } from "./useVocabulary";

/** Queued lookups for reading pages. Words, phrases and sentences all use and fill the word book. */
export function useWordBookLookup() {
  const { user } = useAuth();
  const { lookupOrAddWord, findExistingWord, addWordFromDetails } = useVocabulary();
  const { findExistingSentence, searchSentences, addTranslatedSentence } = useSentenceTranslation();
  const { startLookup, startTranslation, ...queue } = useLookupQueue(
    lookupOrAddWord, formatDefinitionsForDisplay, user?.uid,
  );
  const book = { findExistingWord, addWordFromDetails, findExistingSentence, searchSentences, addTranslatedSentence };

  function lookUp(text: string, source?: LookupSource) {
    const stripped = stripEdgePunctuation(text);
    if (!/[a-z]/i.test(stripped)) return "not_english";
    if (!stripped.includes(" ")) return startLookup(stripped, source);

    return startTranslation(text, async (text, signal, patch): Promise<Partial<LookupItem> | null> => {
      const outcome = await lookUpText(text, signal, book, source);
      if (outcome.status === "aborted") return null;
      if (outcome.status === "failed") {
        const { unsaved, message } = outcome;
        if (!unsaved) return { status: "error", error: message };
        const { english, chinese, keyWords } = unsaved;
        const retrySave = async () => {
          patch({ saveStatus: "pending" });
          const saved = await addTranslatedSentence(english, chinese, keyWords, source?.sourcePdfName);
          patch(saved ? { saveStatus: undefined, retrySave: undefined, isNew: true } : { saveStatus: "failed" });
        };
        return { result: chinese, keyWords, saveStatus: "failed", retrySave };
      }
      const isNew = outcome.status === "added";
      if (outcome.item.kind === "word") {
        const { word } = outcome.item;
        return { type: "word", vocabularyWord: word, emoji: word.emoji, isNew };
      }
      const { chinese, keyWords } = outcome.item.sentence;
      return { result: chinese, keyWords, isNew };
    });
  }

  return { ...queue, lookUp };
}
