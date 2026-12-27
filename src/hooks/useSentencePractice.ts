import {
  useState,
  useCallback,
  useRef,
  useEffect,
  type SetStateAction,
} from "react";
import { useAuth } from "./useAuth";
import { useLanguage } from "./useLanguage";
import {
  addSentences,
  insertSentenceAfter,
  fillSentenceTranslation,
  getSpeechSentences,
  updateSentence,
  deleteSentence as deleteSentenceService,
  clearSpeechSentences,
  updateSentenceOrders,
} from "../services/sentencePracticeService";
import {
  translateWithAI,
  getWordDefinition as getWordDefinitionAI,
} from "../services/aiService";
import type {
  PracticeSentence,
  SentencePracticeFilters,
} from "../types/sentencePractice";

type SentenceViewState = {
  ownerKey: string | null;
  sentences: PracticeSentence[];
  hasMore: boolean;
  lastDocId?: string;
};

type OwnedError = {
  ownerKey: string;
  message: string | null;
};

const emptyView = (ownerKey: string | null): SentenceViewState => ({
  ownerKey,
  sentences: [],
  hasMore: false,
  lastDocId: undefined,
});

const makeOwnerKey = (userId: string, speechId: string) =>
  JSON.stringify([userId, speechId]);

export const useSentencePractice = (speechId: string | null) => {
  const { user } = useAuth();
  const userId = user?.uid ?? null;
  // Messages are translated when an operation finishes; a ref keeps the
  // callbacks stable across a language change.
  const { t } = useLanguage();
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  });
  const ownerKey =
    userId && speechId ? makeOwnerKey(userId, speechId) : null;

  const [viewState, setViewState] = useState<SentenceViewState>(() =>
    emptyView(ownerKey),
  );
  const [loadingOwnerKey, setLoadingOwnerKey] = useState<string | null>(null);
  const [loadingMoreOwnerKey, setLoadingMoreOwnerKey] = useState<string | null>(
    null,
  );
  const [processingOwnerKey, setProcessingOwnerKey] = useState<string | null>(
    null,
  );
  const [errorState, setErrorState] = useState<OwnedError | null>(null);

  const wordDefinitionCache = useRef<Map<string, string>>(new Map());
  const activeOwnerKeyRef = useRef<string | null>(ownerKey);
  const loadRequestIdRef = useRef(0);
  const loadMoreRequestIdRef = useRef(0);
  const dataEpochRef = useRef(0);
  const foregroundControllerRef = useRef<AbortController | null>(null);

  const pendingTranslations = useRef(new Map<string, AbortController>());

  const ownsCurrentView = viewState.ownerKey === ownerKey;
  const sentences = ownsCurrentView ? viewState.sentences : [];
  const hasMore = ownsCurrentView ? viewState.hasMore : false;
  const lastDocId = ownsCurrentView ? viewState.lastDocId : undefined;
  const loading = ownerKey !== null && loadingOwnerKey === ownerKey;
  const isLoadingMore =
    ownerKey !== null && loadingMoreOwnerKey === ownerKey;
  const isProcessing =
    ownerKey !== null && processingOwnerKey === ownerKey;
  const error =
    ownerKey !== null && errorState?.ownerKey === ownerKey
      ? errorState.message
      : null;

  const isActiveOwner = useCallback(
    (operationOwnerKey: string) =>
      activeOwnerKeyRef.current === operationOwnerKey,
    [],
  );

  const setOwnedError = useCallback(
    (operationOwnerKey: string, message: string | null) => {
      if (!isActiveOwner(operationOwnerKey)) return;
      setErrorState({ ownerKey: operationOwnerKey, message });
    },
    [isActiveOwner],
  );

  const setSentences = useCallback(
    (next: SetStateAction<PracticeSentence[]>) => {
      if (!ownerKey || !isActiveOwner(ownerKey)) return;

      setViewState((previous) => {
        if (!isActiveOwner(ownerKey)) return previous;
        const current =
          previous.ownerKey === ownerKey ? previous : emptyView(ownerKey);
        const nextSentences =
          typeof next === "function" ? next(current.sentences) : next;
        return { ...current, sentences: nextSentences };
      });
    },
    [isActiveOwner, ownerKey],
  );

  const loadSentences = useCallback(
    async (filters?: SentencePracticeFilters) => {
      if (!userId || !speechId || !ownerKey) {
        setViewState(emptyView(null));
        setLoadingOwnerKey(null);
        return;
      }

      const operationOwnerKey = ownerKey;
      const requestId = ++loadRequestIdRef.current;
      const requestEpoch = ++dataEpochRef.current;

      setLoadingOwnerKey(operationOwnerKey);
      setOwnedError(operationOwnerKey, null);

      try {
        const result = await getSpeechSentences(userId, speechId, filters);

        if (
          !isActiveOwner(operationOwnerKey) ||
          requestId !== loadRequestIdRef.current ||
          requestEpoch !== dataEpochRef.current
        ) {
          return;
        }

        setViewState({
          ownerKey: operationOwnerKey,
          sentences: result.sentences,
          hasMore: result.hasMore,
          lastDocId: result.lastDocId,
        });
      } catch (err) {
        if (
          !isActiveOwner(operationOwnerKey) ||
          requestId !== loadRequestIdRef.current
        ) {
          return;
        }
        console.error("Failed to load sentences:", err);
        setOwnedError(operationOwnerKey, tRef.current("practice.sentence.msg.loadFailed"));
      } finally {
        if (requestId === loadRequestIdRef.current) {
          setLoadingOwnerKey((current) =>
            current === operationOwnerKey ? null : current,
          );
        }
      }
    },
    [isActiveOwner, ownerKey, setOwnedError, speechId, userId],
  );

  const loadMore = useCallback(async () => {
    if (
      !userId ||
      !speechId ||
      !ownerKey ||
      !hasMore ||
      !lastDocId ||
      isLoadingMore
    ) {
      return;
    }

    const operationOwnerKey = ownerKey;
    const requestId = ++loadMoreRequestIdRef.current;
    const requestEpoch = dataEpochRef.current;
    const cursor = lastDocId;
    setLoadingMoreOwnerKey(operationOwnerKey);

    try {
      const result = await getSpeechSentences(userId, speechId, { cursor });
      if (
        !isActiveOwner(operationOwnerKey) ||
        requestId !== loadMoreRequestIdRef.current ||
        requestEpoch !== dataEpochRef.current
      ) {
        return;
      }

      setViewState((previous) => {
        if (
          previous.ownerKey !== operationOwnerKey ||
          !isActiveOwner(operationOwnerKey)
        ) {
          return previous;
        }
        const existingIds = new Set(
          previous.sentences.map((sentence) => sentence.id),
        );
        const newSentences = result.sentences.filter(
          (sentence) =>
            sentence.speechId === speechId && !existingIds.has(sentence.id),
        );
        return {
          ownerKey: operationOwnerKey,
          sentences: [...previous.sentences, ...newSentences],
          hasMore: result.hasMore,
          lastDocId: result.lastDocId,
        };
      });
    } catch (err) {
      if (
        !isActiveOwner(operationOwnerKey) ||
        requestId !== loadMoreRequestIdRef.current
      ) {
        return;
      }
      console.error("Failed to load more sentences:", err);
      setOwnedError(operationOwnerKey, tRef.current("practice.sentence.msg.loadMoreFailed"));
    } finally {
      if (requestId === loadMoreRequestIdRef.current) {
        setLoadingMoreOwnerKey((current) =>
          current === operationOwnerKey ? null : current,
        );
      }
    }
  }, [
    hasMore,
    isActiveOwner,
    isLoadingMore,
    lastDocId,
    ownerKey,
    setOwnedError,
    speechId,
    userId,
  ]);

  const translateSavedSentence = useCallback(
    async (id: string, english: string, onFailure?: () => void) => {
      const controller = new AbortController();
      const { signal } = controller;
      pendingTranslations.current.set(id, controller);
      try {
        const chinese = await translateWithAI(english, signal);
        if (signal.aborted) return;
        if (!chinese) {
          onFailure?.();
          return;
        }
        const updated = await fillSentenceTranslation(id, english, chinese);
        if (!updated || signal.aborted) return;
        setSentences((current) =>
          current.map((sentence) =>
            sentence.id === id && sentence.english === english && !sentence.chinese
              ? { ...sentence, chinese, updatedAt: new Date() }
              : sentence,
          ),
        );
      } catch {
        if (!signal.aborted) onFailure?.();
      } finally {
        pendingTranslations.current.delete(id);
      }
    },
    [setSentences],
  );

  const saveSentence = useCallback(
    async (text: string, onTranslationFailure?: () => void, afterId?: string) => {
      if (!userId) return { success: false, message: tRef.current("practice.sentence.msg.notSignedIn") };
      if (!speechId || !ownerKey) {
        return { success: false, message: tRef.current("practice.sentence.msg.chooseVersion") };
      }
      const english = text.trim();
      if (!english) return { success: false, message: tRef.current("practice.sentence.msg.enterText") };

      const controller = new AbortController();
      foregroundControllerRef.current?.abort();
      foregroundControllerRef.current = controller;
      setProcessingOwnerKey(ownerKey);
      setOwnedError(ownerKey, null);

      try {
        const entry = { english, chinese: "", userId, speechId };
        const inserted = afterId ? await insertSentenceAfter(entry, afterId) : null;
        const saved = afterId ? inserted : (await addSentences([entry]))[0];
        if (controller.signal.aborted || !isActiveOwner(ownerKey)) {
          return { success: false, message: tRef.current("practice.sentence.msg.cancelled") };
        }
        if (!saved) throw new Error(tRef.current(afterId
          ? "practice.sentence.insertFailed" : "practice.sentence.msg.incompleteAdd"));

        const now = new Date();
        const sentence = { ...entry, id: saved.id, order: saved.order, createdAt: now, updatedAt: now };
        setViewState(previous => {
          if (previous.ownerKey !== ownerKey || previous.sentences.some(item => item.id === saved.id)) return previous;
          const rows = previous.sentences.map(item => {
            const order = item.id ? inserted?.adjusted.get(item.id) : undefined;
            return order === undefined ? item : { ...item, order };
          });
          const index = afterId ? rows.findIndex(item => item.id === afterId) : -1;
          const position = afterId && index < 0
            ? rows.findIndex(item => (item.order ?? Infinity) > saved.order) : index + 1;
          rows.splice(position < 0 ? rows.length : position, 0, sentence);
          return { ...previous, sentences: rows, lastDocId: rows.at(-1)?.id };
        });
        // Each saved entry translates independently of the modal and later saves.
        void translateSavedSentence(saved.id, english, onTranslationFailure);
        return { success: true, message: tRef.current("practice.sentence.msg.added") };
      } catch (err) {
        const message = err instanceof Error ? err.message : tRef.current("practice.sentence.processFailed");
        if (!controller.signal.aborted) setOwnedError(ownerKey, message);
        return { success: false, message };
      } finally {
        if (foregroundControllerRef.current === controller) {
          foregroundControllerRef.current = null;
          setProcessingOwnerKey(null);
        }
      }
    },
    [isActiveOwner, ownerKey, setOwnedError, speechId, translateSavedSentence, userId],
  );

  const translateSingle = useCallback(
    async (
      english: string,
      signal?: AbortSignal,
    ): Promise<string | null> => {
      return translateWithAI(english, signal);
    },
    [],
  );

  const editSentence = useCallback(
    async (
      sentenceId: string,
      newEnglish: string,
    ): Promise<{ success: boolean; message?: string; translationFailed?: boolean }> => {
      if (!userId || !speechId || !ownerKey) {
        return { success: false, message: tRef.current("practice.sentence.msg.notSignedIn") };
      }

      const operationOwnerKey = ownerKey;
      foregroundControllerRef.current?.abort();
      const controller = new AbortController();
      foregroundControllerRef.current = controller;
      setProcessingOwnerKey(operationOwnerKey);

      const applyUpdates = async (
        updates: Partial<Pick<PracticeSentence, "english" | "chinese">>,
      ) => {
        await updateSentence(sentenceId, updates);
        if (!isActiveOwner(operationOwnerKey)) return;
        setViewState((previous) =>
          previous.ownerKey === operationOwnerKey
            ? {
                ...previous,
                sentences: previous.sentences.map((sentence) =>
                  sentence.id === sentenceId
                    ? { ...sentence, ...updates, updatedAt: new Date() }
                    : sentence,
                ),
              }
            : previous,
        );
      };

      try {
        // The wording is saved on its own first, so a translation outage
        // never blocks or discards the edit.
        try {
          await applyUpdates({ english: newEnglish });
          pendingTranslations.current.get(sentenceId)?.abort();
        } catch (err) {
          console.error("Failed to edit sentence:", err);
          const message = err instanceof Error ? err.message : tRef.current("practice.sentence.updateFailed");
          return { success: false, message };
        }

        try {
          const newChinese = await translateSingle(newEnglish, controller.signal);
          if (newChinese && !controller.signal.aborted) {
            await applyUpdates({ chinese: newChinese });
            return { success: true, message: tRef.current("practice.sentence.msg.updated") };
          }
        } catch (err) {
          if (!controller.signal.aborted) {
            console.error("Failed to translate edited sentence:", err);
          }
        }
        return {
          success: true,
          translationFailed: true,
          message: tRef.current("practice.sentence.msg.updatedNoTranslation"),
        };
      } finally {
        if (foregroundControllerRef.current === controller) {
          foregroundControllerRef.current = null;
          setProcessingOwnerKey((current) =>
            current === operationOwnerKey ? null : current,
          );
        }
      }
    },
    [isActiveOwner, ownerKey, speechId, translateSingle, userId],
  );

  const deleteSentence = useCallback(
    async (
      sentenceId: string,
    ): Promise<{ success: boolean; message?: string }> => {
      if (!userId || !speechId || !ownerKey) {
        return { success: false, message: tRef.current("practice.sentence.msg.notSignedIn") };
      }

      const operationOwnerKey = ownerKey;
      try {
        await deleteSentenceService(sentenceId);
        pendingTranslations.current.get(sentenceId)?.abort();
        if (isActiveOwner(operationOwnerKey)) {
          setViewState((previous) => {
            if (previous.ownerKey !== operationOwnerKey) return previous;
            const nextSentences = previous.sentences.filter(
              (sentence) => sentence.id !== sentenceId,
            );
            return {
              ...previous,
              sentences: nextSentences,
              lastDocId:
                previous.lastDocId === sentenceId
                  ? nextSentences.at(-1)?.id
                  : previous.lastDocId,
            };
          });
        }
        return { success: true, message: tRef.current("practice.sentence.msg.deleted") };
      } catch (err) {
        console.error("Failed to delete sentence:", err);
        const message = err instanceof Error ? err.message : tRef.current("practice.sentence.deleteFailed");
        return { success: false, message };
      }
    },
    [isActiveOwner, ownerKey, speechId, userId],
  );

  const clearAll = useCallback(
    async (
      targetSpeechId: string | null = speechId,
    ): Promise<{ success: boolean; message?: string }> => {
      if (!userId) return { success: false, message: tRef.current("practice.sentence.msg.notSignedIn") };
      if (!targetSpeechId) {
        return { success: false, message: tRef.current("practice.sentence.msg.chooseVersion") };
      }

      const operationOwnerKey = makeOwnerKey(userId, targetSpeechId);
      if (isActiveOwner(operationOwnerKey)) {
        dataEpochRef.current += 1;
        loadRequestIdRef.current += 1;
        loadMoreRequestIdRef.current += 1;
        setLoadingMoreOwnerKey((current) =>
          current === operationOwnerKey ? null : current,
        );
      }

      try {
        await clearSpeechSentences(userId, targetSpeechId);
        if (isActiveOwner(operationOwnerKey)) {
          pendingTranslations.current.forEach((controller) => controller.abort());
          setViewState(emptyView(operationOwnerKey));
        }
        return { success: true, message: tRef.current("practice.sentence.cleared") };
      } catch (err) {
        console.error("Failed to clear sentences:", err);
        const message = err instanceof Error ? err.message : tRef.current("practice.sentence.clearFailed");
        setOwnedError(operationOwnerKey, message);
        if (isActiveOwner(operationOwnerKey)) {
          void loadSentences();
        }
        return { success: false, message };
      }
    },
    [isActiveOwner, loadSentences, setOwnedError, speechId, userId],
  );

  const reorderSentences = useCallback(
    async (
      reorderedList: PracticeSentence[],
    ): Promise<{ success: boolean; message?: string }> => {
      if (!userId || !speechId || !ownerKey) {
        return { success: false, message: tRef.current("practice.sentence.msg.notSignedIn") };
      }
      if (
        reorderedList.some(
          (sentence) => !sentence.id || sentence.speechId !== speechId,
        )
      ) {
        return { success: false, message: tRef.current("practice.sentence.msg.reorderMismatch") };
      }

      const operationOwnerKey = ownerKey;
      const orderedIds = reorderedList.map((sentence) => sentence.id!);
      if (isActiveOwner(operationOwnerKey)) {
        dataEpochRef.current += 1;
        loadMoreRequestIdRef.current += 1;
        setViewState((previous) =>
          previous.ownerKey === operationOwnerKey
            ? { ...previous, sentences: reorderedList }
            : previous,
        );
      }

      try {
        const updates = await updateSentenceOrders(userId, speechId, orderedIds);
        const orderById = new Map(
          updates.map((update) => [update.id, update.order]),
        );

        if (isActiveOwner(operationOwnerKey)) {
          dataEpochRef.current += 1;
          setViewState((previous) => {
            if (previous.ownerKey !== operationOwnerKey) return previous;
            const nextSentences = previous.sentences
              .map((sentence) => {
                const persistedOrder = orderById.get(sentence.id!);
                return persistedOrder === undefined
                  ? sentence
                  : { ...sentence, order: persistedOrder };
              })
              .sort(
                (left, right) =>
                  (left.order ?? Number.MAX_SAFE_INTEGER) -
                  (right.order ?? Number.MAX_SAFE_INTEGER),
              );
            return {
              ...previous,
              sentences: nextSentences,
              lastDocId: nextSentences.at(-1)?.id,
            };
          });
        }

        return { success: true };
      } catch (err) {
        console.error("Failed to reorder sentences:", err);
        const message = err instanceof Error ? err.message : tRef.current("practice.sentence.msg.reorderFailed");
        if (isActiveOwner(operationOwnerKey)) {
          dataEpochRef.current += 1;
          await loadSentences();
          setOwnedError(operationOwnerKey, message);
        }
        return { success: false, message };
      }
    },
    [
      isActiveOwner,
      loadSentences,
      ownerKey,
      setOwnedError,
      speechId,
      userId,
    ],
  );

  const getWordDefinition = useCallback(
    async (word: string, signal?: AbortSignal): Promise<string | null> => {
      const normalizedWord = word.toLowerCase().trim();

      if (wordDefinitionCache.current.has(normalizedWord)) {
        return wordDefinitionCache.current.get(normalizedWord) || null;
      }

      const definition = await getWordDefinitionAI(word, signal);
      if (definition) {
        wordDefinitionCache.current.set(normalizedWord, definition);
      }

      return definition;
    },
    [],
  );

  useEffect(() => {
    const translations = pendingTranslations.current;
    // Reset ownership even on an A → B → A switch.
    setProcessingOwnerKey(null);
    activeOwnerKeyRef.current = ownerKey;
    loadRequestIdRef.current += 1;
    loadMoreRequestIdRef.current += 1;
    dataEpochRef.current += 1;
    return () => {
      foregroundControllerRef.current?.abort();
      foregroundControllerRef.current = null;
      translations.forEach((controller) => controller.abort());
      translations.clear();
    };
  }, [ownerKey]);

  useEffect(() => {
    void loadSentences();
  }, [loadSentences]);

  return {
    sentences,
    setSentences,
    loading,
    isLoadingMore,
    isProcessing,
    error,
    hasMore,
    loadSentences,
    loadMore,
    saveSentence,
    translateSingle,
    editSentence,
    deleteSentence,
    clearAll,
    getWordDefinition,
    reorderSentences,
  };
};
