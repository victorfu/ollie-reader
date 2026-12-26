import { useEffect, useState } from "react";
import { useAuth } from "./useAuth";
import { getUserVocabulary } from "../services/vocabularyService";
import { logger } from "../utils/logger";
import type { VocabularyWord } from "../types/vocabulary";

const RECENT_LIMIT = 20;

/**
 * The newest saved words, read while `enabled` and again whenever `refreshKey`
 * changes. The previous list stays up during a refresh.
 */
export function useRecentWords(enabled: boolean, refreshKey: number): VocabularyWord[] {
  const { user } = useAuth();
  const uid = user?.uid;
  const [recent, setRecent] = useState<{ uid: string; words: VocabularyWord[] } | null>(null);

  useEffect(() => {
    if (!uid || !enabled) return;
    let stale = false;
    getUserVocabulary(uid, { limit: RECENT_LIMIT }).then(
      ({ words }) => {
        if (!stale) setRecent({ uid, words });
      },
      (error) => logger.error("Loading recent words failed:", error),
    );
    return () => {
      stale = true;
    };
  }, [uid, enabled, refreshKey]);

  return recent && recent.uid === uid ? recent.words : [];
}
