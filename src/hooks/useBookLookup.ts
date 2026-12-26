import { useRef, useState } from "react";
import type { useVocabulary } from "./useVocabulary";
import type { LookupItem } from "./useLookupQueue";
import type { SaveWord } from "../services/wordLookup";
import type { VocabularyWord } from "../types/vocabulary";

type Book = Pick<ReturnType<typeof useVocabulary>, "lookupOrAddWord" | "includeWord">;

// Hand control back to the search field when the entry is readable. The
// lookup service owns the initial write. Only a retry invokes save directly.
export function useBookLookup({ lookupOrAddWord, includeWord }: Book) {
  const [cards, setCards] = useState<LookupItem[]>([]);
  const sequence = useRef(0);
  const dismiss = (id: string) => setCards(all => all.filter(card => card.id !== id));

  async function lookup(word: string, signal: AbortSignal, onSaved: (entry: VocabularyWord) => void) {
    const id = String(++sequence.current);
    const item: LookupItem = { id, word, type: "word", status: "loading", timestamp: Date.now() };
    const patch = (changes: Partial<LookupItem>) => {
      setCards(all => all.map(card => card.id === id ? { ...card, ...changes } : card));
    };
    let draftReady!: () => void;
    const background = new Promise<null>(resolve => { draftReady = () => resolve(null); });
    let shown = false;
    let retry: SaveWord | undefined;
    const show = (changes: Partial<LookupItem>) => {
      if (shown) patch(changes);
      else setCards(all => [{ ...item, ...changes }, ...all]);
      shown = true;
    };
    function saved(entry: VocabularyWord) {
      includeWord(entry);
      dismiss(id);
      if (String(sequence.current) === id) onSaved(entry);
    }
    async function retrySave() {
      if (!retry) return;
      patch({ saveStatus: "pending" });
      try {
        saved((await retry()).existingWord);
      } catch {
        patch({ saveStatus: "failed" });
      }
    }
    const request = lookupOrAddWord(word, undefined, signal, {
      preview: preview => {
        if (!signal.aborted) show({ preview });
      },
      ready: (draft, save) => {
        if (signal.aborted) return;
        retry = save;
        show({ status: "success", preview: undefined, vocabularyWord: draft, saveStatus: "pending" });
        draftReady();
      },
    }).then(result => {
      if (retry) {
        if (result.success && result.existingWord) saved(result.existingWord);
        else patch({ saveStatus: "failed", retrySave });
      } else if (shown) {
        dismiss(id);
      }
      return result;
    });
    return Promise.race([request, background]);
  }

  return { cards, dismiss, lookup };
}
