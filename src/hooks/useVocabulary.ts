import type { QueryDocumentSnapshot } from "../utils/firestore";
import { lookupWord, type LookupProgress } from "../services/wordLookup";
import type { LookupSource } from "../services/textLookup";
import { notifyAdded } from "../services/vocabularyCache";
import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { useAuth } from "./useAuth";
import {
  addVocabularyWord,
  getUserVocabulary,
  getVocabularyWord,
  updateVocabularyWord,
  deleteVocabularyWord,
  checkWordExists,
  getUserWordTags,
  getVocabularyForReview,
  updateReviewStats,
  searchUserVocabulary,
  getUserVocabularyCount,
} from "../services/vocabularyService";
import { generateWordDetails, type WordDetails } from "../services/aiService";
import { isAbortError } from "../utils/errorUtils";
import { getFirestoreErrorMessage } from "../utils/firestoreErrors";
import type {
  VocabularyWord,
  VocabularyFilters,
  ReviewMode,
  Definition,
  VocabularySearchOptions,
} from "../types/vocabulary";

// Helper to format definitions for display.
// Defaults to English-to-English; pass { includeChinese: true } to also show
// the Traditional Chinese gloss on a follow-up line.
export const formatDefinitionsForDisplay = (
  word: VocabularyWord,
  options: { includeChinese?: boolean } = {},
): string => {
  if (!word.definitions || word.definitions.length === 0) {
    return "";
  }

  const { includeChinese = false } = options;
  const lines: string[] = [];

  // Add emoji if available
  const header = [word.emoji].filter(Boolean).join(" ");
  if (header) {
    lines.push(header);
  }

  // Add definitions: English first, optional Chinese gloss underneath
  word.definitions.forEach((def: Definition, index: number) => {
    const partOfSpeech = def.partOfSpeech ? `(${def.partOfSpeech}) ` : "";
    const englishDef = def.definition || def.definitionChinese || "";
    lines.push(`${index + 1}. ${partOfSpeech}${englishDef}`);

    if (includeChinese && def.definitionChinese && def.definition) {
      lines.push(`   ${def.definitionChinese}`);
    }
  });

  return lines.join("\n");
};

const AI_DETAILS_UNAVAILABLE_MESSAGE = "無法取得 AI 生成的內容";

const hasUsableWordDetails = (
  details: WordDetails | null,
): details is WordDetails =>
  Boolean(
    details?.definitions?.some((definition) =>
      Boolean(
        definition.definition?.trim() ||
          definition.definitionChinese?.trim(),
      ),
    ),
  );

// Every distinct tag, sorted. Later sources describe a word more recently:
// the whole-book read, then the loaded pages, then this session's edits
// (null marks a deleted word).
const collectAvailableTags = (
  bookTags: ReadonlyMap<string, string[]> | null,
  words: VocabularyWord[],
  tagEdits: ReadonlyMap<string, string[] | null>,
): string[] => {
  const tagsByWordId = new Map(bookTags ?? []);
  for (const word of words) {
    if (word.id) tagsByWordId.set(word.id, word.tags);
  }
  for (const [wordId, tags] of tagEdits) {
    if (tags) {
      tagsByWordId.set(wordId, tags);
    } else {
      tagsByWordId.delete(wordId);
    }
  }

  const tags = new Set<string>();
  for (const wordTags of tagsByWordId.values()) {
    wordTags.forEach((tag) => tags.add(tag));
  }
  return Array.from(tags).sort();
};

export const useVocabulary = () => {
  const { user } = useAuth();
  const [words, setWords] = useState<VocabularyWord[]>([]);
  const [loading, setLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [lastDocId, setLastDocId] = useState<string | undefined>(undefined);
  // Tags of the whole book, read only on demand (see loadAllTags).
  const [bookTags, setBookTags] = useState<ReadonlyMap<string, string[]> | null>(
    null,
  );
  const [tagEdits, setTagEdits] = useState<
    ReadonlyMap<string, string[] | null>
  >(() => new Map());
  const abortControllerRef = useRef<AbortController | null>(null);
  const currentFiltersRef = useRef<VocabularyFilters | undefined>(undefined);
  const loadRequestIdRef = useRef(0);
  const pageBoundary = useRef<QueryDocumentSnapshot | undefined>(undefined);
  const [fullyLoaded, setFullyLoaded] = useState(false);
  const [pageError, setPageError] = useState<"first" | "more" | null>(null);
  // A background save can finish before the first page arrives.
  const addedDuringLoad = useRef<Set<string> | null>(null);
  const bookTagsRequestRef = useRef<{
    uid: string;
    request: Promise<void>;
  } | null>(null);
  const activeUidRef = useRef(user?.uid);

  useEffect(() => {
    activeUidRef.current = user?.uid;
    loadRequestIdRef.current += 1;
    pageBoundary.current = undefined;
    setPageError(null);
    setFullyLoaded(false);
    addedDuringLoad.current = null;
    abortControllerRef.current?.abort();
    bookTagsRequestRef.current = null;
    setWords([]);
    setHasMore(false);
    setLastDocId(undefined);
    setLoading(false);
    setIsLoadingMore(false);
    setError(null);
    setBookTags(null);
    setTagEdits(new Map());
  }, [user?.uid]);

  // Cleanup abort controller on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Preserve the pagination cursor and any pages already loaded in the book.
  const includeWord = useCallback((word: VocabularyWord) => {
    if (!word.id || word.userId !== activeUidRef.current) return;
    addedDuringLoad.current?.add(word.id);
    setWords(previous => [word, ...previous.filter(item => item.id !== word.id)]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()));
  }, []);

  // Add a word to vocabulary
  const addWord = useCallback(
    async (
      word: string,
      context?: {
        sourceContext?: string;
        sourcePdfName?: string;
        sourcePage?: number;
      },
    ): Promise<{ success: boolean; wordId?: string; message?: string }> => {
      if (!user) {
        return { success: false, message: "User not authenticated" };
      }

      const trimmedWord = word.trim();
      if (!trimmedWord) {
        return { success: false, message: "Word cannot be empty" };
      }

      // Abort any previous request
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsAdding(true);
      setError(null);

      try {
        // Check if word already exists
        const existingWord = await checkWordExists(
          user.uid,
          trimmedWord.toLowerCase(),
        );
        if (existingWord) {
          return {
            success: false,
            message: "Word already in vocabulary",
            wordId: existingWord.id,
          };
        }

        // Check if aborted
        if (controller.signal.aborted) {
          return { success: false, message: "Request cancelled" };
        }

        // Fetch word details from AI service
        const details = await generateWordDetails(trimmedWord, controller.signal);

        // Check if aborted
        if (controller.signal.aborted) {
          return { success: false, message: "Request cancelled" };
        }

        if (!hasUsableWordDetails(details)) {
          return { success: false, message: AI_DETAILS_UNAVAILABLE_MESSAGE };
        }

        // Create vocabulary word (ensure no undefined values)
        const newWord: Omit<
          VocabularyWord,
          "id" | "createdAt" | "updatedAt" | "reviewCount"
        > = {
          word: trimmedWord.toLowerCase(),
          userId: user.uid,
          ...(details?.emoji && { emoji: details.emoji }),
          definitions: details?.definitions || [],
          examples: details?.examples || [],
          synonyms: details?.synonyms || [],
          antonyms: details?.antonyms || [],
          ...(context?.sourceContext && {
            sourceContext: context.sourceContext.trim(),
          }),
          ...(context?.sourcePdfName && {
            sourcePdfName: context.sourcePdfName.trim(),
          }),
          ...(context?.sourcePage && { sourcePage: context.sourcePage }),
          tags: [],
        };

        const added = await addVocabularyWord(newWord);

        return {
          success: true,
          wordId: added.id,
          message: added.created
            ? "Word added successfully"
            : "Word already in vocabulary",
        };
      } catch (err) {
        // Ignore abort errors
        if (isAbortError(err)) {
          return { success: false, message: "Request cancelled" };
        }
        const message = getFirestoreErrorMessage(err, "Failed to add word");
        setError(message);
        return { success: false, message };
      } finally {
        // 無條件重置 loading 狀態，避免 abort 時卡住
        setIsAdding(false);
      }
    },
    [user],
  );

  // Lookup word in vocabulary, add if not exists, return definition either way
  const lookupOrAddWord = useCallback(
    async (
      word: string,
      context?: {
        sourceContext?: string;
        sourcePdfName?: string;
        sourcePage?: number;
      },
      signal?: AbortSignal,
      progress?: LookupProgress,
    ): Promise<{
      success: boolean;
      existingWord?: VocabularyWord;
      isNew: boolean;
      message?: string;
    }> => {
      if (!user) {
        return { success: false, isNew: false, message: "User not authenticated" };
      }

      const trimmedWord = word.trim();
      if (!trimmedWord) {
        return { success: false, isNew: false, message: "Word cannot be empty" };
      }

      // When an external signal is provided, the caller manages abort and state.
      // Otherwise, use the internal abort controller.
      let effectiveSignal: AbortSignal;
      if (signal) {
        effectiveSignal = signal;
      } else {
        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;
        effectiveSignal = controller.signal;
      }

      if (!signal) {
        setIsAdding(true);
      }
      setError(null);

      try {
        const result = await lookupWord(user.uid, trimmedWord, context, effectiveSignal, progress);
        return {
          success: true,
          ...result,
          message: result.isNew ? "Word added to vocabulary" : "Word found in vocabulary",
        };
      } catch (err) {
        // Ignore abort errors
        if (isAbortError(err)) {
          return { success: false, isNew: false, message: "Request cancelled" };
        }
        const message = getFirestoreErrorMessage(err, "Failed to lookup word");
        if (!progress) setError(message);
        return { success: false, isNew: false, message };
      } finally {
        if (!signal) {
          setIsAdding(false);
        }
      }
    },
    [user],
  );

  // Find a word already saved in the vocabulary without triggering AI
  const findExistingWord = useCallback(
    async (word: string): Promise<VocabularyWord | null> => {
      if (!user) return null;

      const trimmedWord = word.trim();
      if (!trimmedWord) return null;

      try {
        return await checkWordExists(user.uid, trimmedWord.toLowerCase());
      } catch (err) {
        if (!isAbortError(err)) {
          console.error("Failed to check existing word:", err);
        }
        return null;
      }
    },
    [user],
  );

  // Save a word using precomputed details (no AI call here) — used when the
  // details were already generated elsewhere, e.g. by smartLookup.
  const addWordFromDetails = useCallback(
    async (
      word: string,
      details: WordDetails,
      source?: LookupSource,
    ): Promise<{
      success: boolean;
      word?: VocabularyWord;
      existing?: boolean;
      message?: string;
    }> => {
      if (!user) {
        return { success: false, message: "User not authenticated" };
      }

      const trimmedWord = word.trim();
      if (!trimmedWord) {
        return { success: false, message: "Word cannot be empty" };
      }

      try {
        // Race guard: the word may have been added since the caller checked
        const existingWord = await checkWordExists(
          user.uid,
          trimmedWord.toLowerCase(),
        );
        if (existingWord) {
          return { success: true, word: existingWord, existing: true };
        }

        if (!hasUsableWordDetails(details)) {
          return { success: false, message: AI_DETAILS_UNAVAILABLE_MESSAGE };
        }

        const newWord: Omit<
          VocabularyWord,
          "id" | "createdAt" | "updatedAt" | "reviewCount"
        > = {
          word: trimmedWord.toLowerCase(),
          userId: user.uid,
          ...(details.emoji && { emoji: details.emoji }),
          definitions: details.definitions || [],
          examples: details.examples || [],
          synonyms: details.synonyms || [],
          antonyms: details.antonyms || [],
          ...(source?.sourceContext && { sourceContext: source.sourceContext.trim() }),
          ...(source?.sourcePdfName && { sourcePdfName: source.sourcePdfName.trim() }),
          ...(source?.sourcePage && { sourcePage: source.sourcePage }),
          tags: [],
        };

        const added = await addVocabularyWord(newWord);

        if (!added.created && added.word) {
          return { success: true, word: added.word, existing: true };
        }

        const createdWord: VocabularyWord = {
          ...newWord,
          id: added.id,
          createdAt: new Date(),
          updatedAt: new Date(),
          reviewCount: 0,
        };

        notifyAdded(createdWord);
        return { success: true, word: createdWord };
      } catch (err) {
        if (isAbortError(err)) {
          return { success: false, message: "Request cancelled" };
        }
        const message = getFirestoreErrorMessage(err, "Failed to add word");
        setError(message);
        return { success: false, message };
      }
    },
    [user],
  );

  // Load user's vocabulary with pagination
  const loadVocabulary = useCallback(
    async (filters?: VocabularyFilters) => {
      if (!user) {
        return;
      }

      const uid = user.uid;

      // 使用請求 ID 來追蹤最新的請求，避免競爭條件
      const requestId = ++loadRequestIdRef.current;
      setFullyLoaded(false);
      setPageError(null);
      const additions = new Set<string>();
      addedDuringLoad.current = additions;

      setLoading(true);
      setIsLoadingMore(false);
      setError(null);
      currentFiltersRef.current = filters;

      try {
        const result = await getUserVocabulary(uid, filters);

        // 確認這是最新的請求
        if (
          requestId !== loadRequestIdRef.current ||
          activeUidRef.current !== uid
        ) {
          return;
        }

        setWords(previous => {
          if (!additions.size) return result.words;
          const added = previous.filter(item => item.id && additions.has(item.id));
          return [...added, ...result.words.filter(item => !item.id || !additions.has(item.id))];
        });
        setHasMore(result.hasMore);
        setLastDocId(result.lastDocId);
        pageBoundary.current = result.lastSnapshot;
        setFullyLoaded(!result.hasMore && !filters?.searchQuery && !filters?.tags?.length && !filters?.difficulty && !filters?.cursor);
      } catch (err) {
        // Ignore abort errors or outdated requests
        if (
          isAbortError(err) ||
          requestId !== loadRequestIdRef.current ||
          activeUidRef.current !== uid
        ) {
          return;
        }
        setPageError("first");
        const message =
          err instanceof Error ? err.message : "Failed to load vocabulary";
        setError(message);
      } finally {
        // 只有最新的請求才更新 loading 狀態
        if (
          requestId === loadRequestIdRef.current &&
          activeUidRef.current === uid
        ) {
          addedDuringLoad.current = null;
          setLoading(false);
        }
      }
    },
    [user],
  );

  // Load more vocabulary words (pagination)
  const loadMore = useCallback(async () => {
    if (!user || !hasMore || !lastDocId || isLoadingMore) {
      return;
    }

    const uid = user.uid;
    const requestId = loadRequestIdRef.current;
    const cursor = lastDocId;

    setPageError(null);
    setIsLoadingMore(true);
    setError(null);

    try {
      const filters = {
        ...currentFiltersRef.current,
        cursor,
        cursorSnapshot: pageBoundary.current,
      };
      const result = await getUserVocabulary(uid, filters);
      if (
        requestId !== loadRequestIdRef.current ||
        activeUidRef.current !== uid
      ) {
        return;
      }
      // Deduplicate words to prevent React key warnings
      setWords((prev) => {
        const existingIds = new Set(prev.map((w) => w.id));
        const newWords = result.words.filter((w) => !existingIds.has(w.id));
        return [...prev, ...newWords];
      });
      setHasMore(result.hasMore);
      setLastDocId(result.lastDocId);
      pageBoundary.current = result.lastSnapshot;
      const initial = currentFiltersRef.current;
      setFullyLoaded(!result.hasMore && !initial?.searchQuery && !initial?.tags?.length && !initial?.difficulty && !initial?.cursor);
    } catch (err) {
      // Ignore abort errors
      if (
        isAbortError(err) ||
        requestId !== loadRequestIdRef.current ||
        activeUidRef.current !== uid
      ) {
        return;
      }
      setPageError("more");
      const message =
        err instanceof Error ? err.message : "Failed to load more vocabulary";
      setError(message);
    } finally {
      if (
        requestId === loadRequestIdRef.current &&
        activeUidRef.current === uid
      ) {
        setIsLoadingMore(false);
      }
    }
  }, [user, hasMore, lastDocId, isLoadingMore]);

  // Get a single word (does not affect global loading state)
  const getWord = useCallback(async (wordId: string) => {
    setError(null);

    try {
      return await getVocabularyWord(wordId);
    } catch (err) {
      // Ignore abort errors
      if (isAbortError(err)) return null;
      const message = err instanceof Error ? err.message : "Failed to get word";
      setError(message);
      return null;
    }
  }, []);

  // Update a word (does not affect global loading state)
  const updateWord = useCallback(
    async (wordId: string, updates: Partial<VocabularyWord>) => {
      setError(null);

      try {
        await updateVocabularyWord(wordId, updates);
        // Update only the specific word in the list
        setWords((prev) =>
          prev.map((w) => (w.id === wordId ? { ...w, ...updates } : w)),
        );
        const { tags } = updates;
        if (tags) {
          setTagEdits((prev) => new Map(prev).set(wordId, tags));
        }
        return { success: true };
      } catch (err) {
        // Ignore abort errors
        if (isAbortError(err)) {
          return { success: false, message: "Request cancelled" };
        }
        const message =
          err instanceof Error ? err.message : "Failed to update word";
        setError(message);
        return { success: false, message };
      }
    },
    [],
  );

  // Delete a word (does not affect global loading state)
  const deleteWord = useCallback(async (wordId: string) => {
    setError(null);

    try {
      await deleteVocabularyWord(wordId);
      setWords((prev) => prev.filter((w) => w.id !== wordId));
      setTagEdits((prev) => new Map(prev).set(wordId, null));
      return { success: true };
    } catch (err) {
      // Ignore abort errors
      if (isAbortError(err)) {
        return { success: false, message: "Request cancelled" };
      }
      const message =
        err instanceof Error ? err.message : "Failed to delete word";
      setError(message);
      return { success: false, message };
    }
  }, []);

  // Tags for suggestions: the loaded pages' tags at no cost, plus the rest of
  // the book once loadAllTags has read it.
  const availableTags = useMemo(
    () => collectAvailableTags(bookTags, words, tagEdits),
    [bookTags, words, tagEdits],
  );

  // Read every word's tags. This costs one read per word, so it runs at most
  // once per user, when a complete tag list is shown (the tag editor); this
  // session's edits and deletes then keep the list current without rereading.
  const loadAllTags = useCallback((): Promise<void> => {
    if (!user) return Promise.resolve();
    const uid = user.uid;
    const pending = bookTagsRequestRef.current;
    if (pending?.uid === uid) return pending.request;

    const request = getUserWordTags(uid).then(
      (tags) => {
        if (activeUidRef.current === uid) setBookTags(tags);
      },
      (err) => {
        console.error("Failed to get tags:", err);
        // Let the next request try again.
        if (bookTagsRequestRef.current?.request === request) {
          bookTagsRequestRef.current = null;
        }
      },
    );
    bookTagsRequestRef.current = { uid, request };
    return request;
  }, [user]);

  // Get total word count for review settings
  const getWordCount = useCallback(async (): Promise<number> => {
    if (!user) return 0;

    try {
      return await getUserVocabularyCount(user.uid);
    } catch (err) {
      console.error("Failed to get word count:", err);
      return words.length;
    }
  }, [user, words.length]);

  // Update review statistics (remembered or forgot)
  const updateReview = useCallback(
    async (wordId: string, remembered: boolean) => {
      try {
        await updateReviewStats(wordId, remembered);
        // Update local state
        setWords((prev) =>
          prev.map((w) =>
            w.id === wordId
              ? {
                  ...w,
                  reviewCount: (w.reviewCount || 0) + 1,
                  lastReviewedAt: new Date(),
                  rememberedCount: remembered
                    ? (w.rememberedCount || 0) + 1
                    : w.rememberedCount,
                  forgotCount: !remembered
                    ? (w.forgotCount || 0) + 1
                    : w.forgotCount,
                }
              : w,
          ),
        );
        return { success: true };
      } catch (err) {
        console.error("Failed to update review stats:", err);
        return { success: false, message: "複習紀錄儲存失敗，請再試一次" };
      }
    },
    [],
  );

  // Regenerate word details using AI
  const regenerateWordDetails = useCallback(
    async (
      wordId: string,
      word: string,
      signal?: AbortSignal,
    ): Promise<{
      success: boolean;
      message?: string;
      updatedWord?: Partial<VocabularyWord>;
    }> => {
      try {
        // Fetch new word details from AI service
        const details = await generateWordDetails(word, signal);

        if (!hasUsableWordDetails(details)) {
          return { success: false, message: AI_DETAILS_UNAVAILABLE_MESSAGE };
        }

        // 檢查是否已被取消
        if (signal?.aborted) {
          return { success: false, message: "Request cancelled" };
        }

        const updates: Partial<VocabularyWord> = {
          ...(details.emoji && { emoji: details.emoji }),
          definitions: details.definitions || [],
          examples: details.examples || [],
          synonyms: details.synonyms || [],
          antonyms: details.antonyms || [],
        };

        // Update in Firestore
        await updateVocabularyWord(wordId, updates);

        // Update local state
        setWords((prev) =>
          prev.map((w) => (w.id === wordId ? { ...w, ...updates } : w)),
        );

        return {
          success: true,
          message: "已重新生成解釋",
          updatedWord: updates,
        };
      } catch (err) {
        if (isAbortError(err)) {
          return { success: false, message: "Request cancelled" };
        }
        console.error("Failed to regenerate word details:", err);
        const message = err instanceof Error ? err.message : "重新生成失敗";
        return { success: false, message };
      }
    },
    [],
  );

  // Load words for review mode with smart or tag-based selection
  const loadWordsForReview = useCallback(
    async (
      maxWords: number = 10,
      mode: ReviewMode = "smart",
      selectedTag?: string,
    ): Promise<VocabularyWord[]> => {
      if (!user) return [];

      try {
        return await getVocabularyForReview(user.uid, maxWords, mode, selectedTag);
      } catch (err) {
        console.error("Failed to load words for review:", err);
        return [];
      }
    },
    [user],
  );

  // Search all vocabulary words (not just loaded ones)
  const searchWords = useCallback(
    async (
      searchQuery: string,
      options?: VocabularySearchOptions,
    ): Promise<VocabularyWord[]> => {
      if (!user) return [];

      return searchUserVocabulary(user.uid, searchQuery, options);
    },
    [user],
  );

  return {
    fullyLoaded,
    pageError,
    words,
    loading,
    isLoadingMore,
    isAdding,
    error,
    hasMore,
    addWord,
    lookupOrAddWord,
    findExistingWord,
    addWordFromDetails,
    loadVocabulary,
    includeWord,
    loadMore,
    getWord,
    updateWord,
    deleteWord,
    availableTags,
    loadAllTags,
    getWordCount,
    updateReview,
    regenerateWordDetails,
    loadWordsForReview,
    searchWords,
  };
};
