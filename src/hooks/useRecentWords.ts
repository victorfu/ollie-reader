import { useEffect, useState } from "react";
import { useAuth } from "./useAuth";
import { getUserVocabulary } from "../services/vocabularyService";
import { cacheRevision, onVocabularyChange, rememberWord } from "../services/vocabularyCache";
import { logger } from "../utils/logger";
import type { VocabularyWord } from "../types/vocabulary";

const RECENT_LIMIT = 20;

export function useRecentWords(enabled: boolean): VocabularyWord[] {
  const uid = useAuth().user?.uid;
  const [recent, setRecent] = useState<{ uid: string; words: VocabularyWord[] } | null>(null);

  useEffect(() => {
    if (!uid || !enabled) return;
    let stale = false;
    let added: VocabularyWord[] = [];
    const refresh = async () => {
      const version = cacheRevision();
      added = [];
      try {
        const { words } = await getUserVocabulary(uid, { limit: RECENT_LIMIT });
        if (stale || version !== cacheRevision()) return;
        for (const word of words) rememberWord(word, version);
        // A lookup may have committed while the initial read was in flight.
        const ids = new Set(added.map(word => word.id));
        setRecent({ uid, words: [...added, ...words.filter(w => !ids.has(w.id))].slice(0, RECENT_LIMIT) });
      } catch (error) {
        logger.error("Loading recent words failed:", error);
      }
    };
    void refresh();
    const unsubscribe = onVocabularyChange(word => {
      if (!word) {
        void refresh();
        return;
      }
      if (word.userId !== uid) return;
      added = [word, ...added].slice(0, RECENT_LIMIT);
      setRecent(previous => {
        const words = previous?.uid === uid ? previous.words : [];
        return { uid, words: [word, ...words.filter(w => w.id !== word.id)].slice(0, RECENT_LIMIT) };
      });
    });
    return () => {
      stale = true;
      unsubscribe();
    };
  }, [uid, enabled]);

  return recent && recent.uid === uid ? recent.words : [];
}
