import { useBookLookup } from "../../hooks/useBookLookup";
import { useSettings } from "../../hooks/useSettings";
import { LookupResultCard } from "../PdfReader/LookupResultCard";
import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import type { FormEvent, ReactNode } from "react";
import { BookRows } from "./BookRows";
import { EntryNavigation } from "./EntryNavigation";
import { BookHint } from "./BookHint";
import {
  BookOpen, TextSearch, Library, Plus, ArrowUpRight,
  CircleAlert,
  CircleCheck,
  CornerDownLeft,
  Search,
  X,
} from "lucide-react";
import { useVocabulary } from "../../hooks/useVocabulary";
import { useSentenceTranslation } from "../../hooks/useSentenceTranslation";
import { useDebounce } from "../../hooks/useDebounce";
import { useCefrLevels } from "../../hooks/useCefrLevels";
import { smartLookup } from "../../services/aiService";
import { isTranslationServiceError } from "../../services/translationErrors";
import type { VocabularyWord, VocabularyFilters } from "../../types/vocabulary";
import type { SentenceTranslation } from "../../types/sentenceTranslation";
import { WordDetail } from "./WordDetail";
import { Toast } from "../common/Toast";
import { ConfirmModal } from "../common/ConfirmModal";
import { T } from "../common/T";
import { useLanguage } from "../../hooks/useLanguage";
import type { MessageKey, MessageParams } from "../../i18n/translate";

import { WordDetailPanel } from "./WordDetailPanel";
import { SentenceDetail } from "../SentenceTranslation/SentenceDetail";
import { SentenceDetailPanel } from "../SentenceTranslation/SentenceDetailPanel";
import { useIsDesktop } from "../../hooks/useMediaQuery";
import {
  toolbarFieldClass,
  toolbarPrimaryButtonClass,
} from "../common/toolbarStyles";
import {
  computeMergedFeed,
  feedItemKey,
  filterFeedItemsByType,
  groupFeedItemsByDate,
  type FeedItem,
  type FeedTypeFilter,
} from "../../utils/unifiedFeed";
import {
  findExactFeedItem,
  mergeFeedItems,
  searchFeedItems,
  stripEdgePunctuation,
  toSearchKey,
} from "../../utils/vocabularySearch";

// The feed is always newest-first; sorting UI was removed with the tab merge.
const FEED_FILTERS: VocabularyFilters = {
  sortBy: "createdAt",
  sortOrder: "desc",
};

// Account-wide word matches fetched per search. Local (already loaded) matches
// are shown as well, so this only bounds what the prefix query pulls down.
const REMOTE_WORD_SEARCH_LIMIT = 50;

// Han + kana + hangul — the smart query only handles English input.
const CJK_PATTERN = /\p{Script=Han}|[぀-ヿ가-힯]/u;

type Translate = (key: MessageKey, params?: MessageParams) => string;

// The hint already says how to retry, so a message's own "請稍後再試" and
// final punctuation would read twice ("查詢失敗，請稍後再試，按 Enter…").
const RETRY_LATER_SUFFIX =
  /[，,.\s]*(?:請稍後再試|please try again later)[\s。.!！]*$/iu;
const TRAILING_PUNCTUATION = /[\s.,;:!?。，、；：！？…]+$/u;

const toRetryHint = (message: string, t: Translate): string => {
  const reason =
    message
      .replace(RETRY_LATER_SUFFIX, "")
      .replace(TRAILING_PUNCTUATION, "") || t("reader.lookup.lookupFailed");
  return t("reader.vocab.retryHint", { reason });
};

const TYPE_FILTERS: Array<{ value: FeedTypeFilter; label: MessageKey }> = [
  { value: "all", label: "reader.vocab.filter.all" },
  { value: "words", label: "reader.vocab.filter.words" },
  { value: "sentences", label: "reader.vocab.filter.sentences" },
];

const wordItem = (word: VocabularyWord): FeedItem => ({ kind: "word", word });

const sentenceItem = (sentence: SentenceTranslation): FeedItem => ({
  kind: "sentence",
  sentence,
});

const feedItemId = (item: FeedItem): string | undefined =>
  item.kind === "word" ? item.word.id : item.sentence.id;

type LookupOutcome =
  | { status: "added" | "existing"; item: FeedItem }
  | { status: "failed"; message: string }
  | { status: "aborted" }
  | { status: "saving" };

interface FocusRequest {
  /** Select the kept text so typing the next entry replaces it. */
  selectAll: boolean;
  /** What had focus when the lookup started (the field or the add button). */
  trigger: Element | null;
}

/**
 * Where focus goes once a lookup settles. The field takes it back so the next
 * word can be typed right away — unless the user has since moved on to
 * something else. On touch screens a detail sheet opened over the field
 * dismisses the keyboard instead of popping it up behind the sheet.
 */
function settleQueryFocus(
  input: HTMLInputElement,
  { selectAll, trigger }: FocusRequest,
  { isDesktop, sheetOpen }: { isDesktop: boolean; sheetOpen: boolean },
) {
  if (!isDesktop && sheetOpen) {
    input.blur();
    return;
  }
  const active = document.activeElement;
  const movedOn =
    active !== null &&
    active !== document.body &&
    active !== input &&
    active !== trigger &&
    !input.form?.contains(active);
  if (movedOn) return;
  input.focus();
  if (selectAll) {
    input.select();
  } else {
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }
}

export const VocabularyBook = () => {
  const { t, language } = useLanguage();
  const LOOKUP_FAILED_MESSAGE = t("reader.vocab.lookupFailedRetry");
  const {
    words,
    fullyLoaded: allWordsLoaded,
    pageError: wordsError,
    loading,
    isLoadingMore,
    hasMore,
    loadVocabulary,
    loadMore,
    deleteWord,
    includeWord,
    lookupOrAddWord,
    findExistingWord,
    addWordFromDetails,
    updateWord,
    regenerateWordDetails,
    searchWords,
    availableTags,
    loadAllTags,
  } = useVocabulary();
  const {
    sentences,
    fullyLoaded: allSentencesLoaded,
    pageError: sentenceError,
    isLoading: sentencesLoading,
    hasMore: sentencesHasMore,
    loadSentences,
    loadMore: loadMoreSentences,
    findExistingSentence,
    addTranslatedSentence,
    deleteSentence,
    searchSentences,
  } = useSentenceTranslation();
  const book = useBookLookup({ lookupOrAddWord, includeWord });
  const { showChineseTranslation } = useSettings();
  const { levelOf } = useCefrLevels();
  const isDesktop = useIsDesktop();

  // One field for both: typing searches the saved items, submitting looks the
  // text up and saves it (or opens the saved entry when it already exists).
  const [query, setQuery] = useState("");
  // Text being looked up and saved; null while idle.
  const [pendingText, setPendingText] = useState<string | null>(null);
  const isQuerying = pendingText !== null;
  // Why the last submit failed; cleared as soon as the text changes.
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<FeedTypeFilter>("all");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [selected, setSelected] = useState<FeedItem | null>(null);
  const debouncedQuery = useDebounce(query, 180);
  const isSearchActive = query.trim().length > 0;
  const queryKey = toSearchKey(query);
  // Clearing the field (or adding, which clears it) restores the full list
  // right away instead of waiting out the debounce.
  const remoteSearchKey = isSearchActive ? toSearchKey(debouncedQuery) : "";
  const [remoteResults, setRemoteResults] = useState<{
    key: string;
    items: FeedItem[];
    pending: number;
    failed: boolean;
  } | null>(null);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const searchRemoteWords = typeFilter !== "sentences" && !allWordsLoaded && !CJK_PATTERN.test(queryKey);
  const searchRemoteSentences = typeFilter !== "words" && !allSentencesLoaded;
  const isSearching = (searchRemoteWords || searchRemoteSentences) &&
    isSearchActive && queryKey !== "" && (remoteResults?.key !== queryKey || remoteResults.pending > 0);
  const searchFailed = (searchRemoteWords || searchRemoteSentences) &&
    remoteResults?.key === queryKey && remoteResults.failed;
  const isEnglishQuery = !CJK_PATTERN.test(query);
  const canAdd = queryKey !== "" && isEnglishQuery;

  const [toastMessage, setToastMessage] = useState<{
    message: ReactNode;
    type: "success" | "error" | "info";
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{
    kind: "word" | "sentence";
    id: string;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const smartQueryFieldId = "smart-query-input";
  const smartQueryStatusId = "smart-query-status";
  const smartQueryInputRef = useRef<HTMLInputElement>(null);
  const pendingFocusRef = useRef<FocusRequest | null>(null);
  // Set synchronously, unlike pendingText, so a second Enter in the same
  // tick cannot start a second lookup and save.
  const isSubmittingRef = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const queryAbortRef = useRef<AbortController | null>(null);

  const closeToast = useCallback(() => setToastMessage(null), []);

  // Load both streams when the component mounts (or the user changes)
  useEffect(() => {
    void loadVocabulary(FEED_FILTERS);
  }, [loadVocabulary]);

  useEffect(() => {
    void loadSentences();
  }, [loadSentences]);

  // Abort an in-flight smart query when leaving the page
  useEffect(() => {
    return () => {
      queryAbortRef.current?.abort();
    };
  }, []);

  const changeQuery = useCallback((value: string) => {
    if (listRef.current) listRef.current.scrollTop = 0;
    setQuery(value);
    setSubmitError(null);
    if (!value.trim()) setRemoteResults(null);
  }, []);

  const failedWords = typeFilter !== "sentences" && wordsError;
  const failedSentences = typeFilter !== "words" && sentenceError;
  const pageFailed = Boolean(failedWords || failedSentences);
  const retryPages = () => {
    if (failedWords) void (failedWords === "more" ? loadMore() : loadVocabulary(FEED_FILTERS));
    if (failedSentences) void (failedSentences === "more" ? loadMoreSentences() : loadSentences());
  };

  const mergedFeed = useMemo(
    () =>
      computeMergedFeed({
        filter: typeFilter,
        words,
        wordsHasMore: hasMore,
        sentences,
        sentencesHasMore,
      }),
    [typeFilter, words, hasMore, sentences, sentencesHasMore],
  );

  const loadedItems = useMemo(
    () => [...words.map(wordItem), ...sentences.map(sentenceItem)],
    [words, sentences],
  );

  // Every saved item matching the text, best match first. Loaded items are
  // filtered on each keystroke; account-wide results join once the debounced
  // search returns. The loaded copy wins, so edits made here show up.
  const searchItems = useMemo(
    () =>
      isSearchActive
        ? searchFeedItems(
            mergeFeedItems(loadedItems, remoteResults?.key === queryKey ? remoteResults.items : [], selected ? [selected] : []),
            query,
          )
        : null,
    [isSearchActive, loadedItems, remoteResults, queryKey, query, selected],
  );

  const exactMatch = useMemo(
    () => (searchItems ? findExactFeedItem(searchItems, query) : null),
    [searchItems, query],
  );

  const displayItems = useMemo(
    () =>
      searchItems
        ? filterFeedItemsByType(searchItems, typeFilter)
        : mergedFeed.items,
    [searchItems, typeFilter, mergedFeed.items],
  );

  const feedGroups = useMemo(
    () => isSearchActive ? [] : groupFeedItemsByDate(displayItems, language),
    [displayItems, isSearchActive, language],
  );

  // Publish each stream independently; word matches should never have to
  // wait for the initial sentence index download.
  useEffect(() => {
    if (!remoteSearchKey || remoteSearchKey !== queryKey || (!searchRemoteWords && !searchRemoteSentences)) return;
    let cancelled = false;
    const requests: Promise<FeedItem[]>[] = [];
    if (searchRemoteWords) {
      requests.push(searchWords(remoteSearchKey, {
        mode: "prefix", limit: REMOTE_WORD_SEARCH_LIMIT,
      }).then(words => words.map(wordItem)));
    }
    if (searchRemoteSentences) {
      requests.push(searchSentences(remoteSearchKey).then(sentences => sentences.map(sentenceItem)));
    }
    setRemoteResults({ key: remoteSearchKey, items: [], pending: requests.length, failed: false });
    for (const request of requests) {
      void request.catch(() => null).then(items => {
        if (cancelled) return;
        setRemoteResults(previous => previous?.key === remoteSearchKey ? {
          key: remoteSearchKey,
          items: items ? [...previous.items, ...items] : previous.items,
          pending: previous.pending - 1,
          failed: previous.failed || !items,
        } : previous);
      });
    }
    return () => { cancelled = true; };
  }, [remoteSearchKey, queryKey, searchWords, searchSentences, searchRemoteWords, searchRemoteSentences, searchAttempt]);

  // A single word looks up the dictionary directly; multi-word input is
  // classified by AI as a phrase (saved as a word) or a sentence (translated
  // and saved). Anything already saved is returned without calling AI.
  const lookUpAndSave = async (
    text: string,
    signal: AbortSignal,
  ): Promise<LookupOutcome> => {
    const stripped = stripEdgePunctuation(text);
    const failed = (message?: string): LookupOutcome => ({
      status: "failed",
      message: message || LOOKUP_FAILED_MESSAGE,
    });

    if (!stripped.includes(" ")) {
      const res = await book.lookup(stripped, signal, entry => {
        if (isDesktop) setSelected(current => current === selected ? wordItem(entry) : current);
        setToastMessage({
          message: <T k="reader.vocab.wordAdded" params={{ word: entry.word }} />,
          type: "success",
        });
      });
      if (signal.aborted) return { status: "aborted" };
      if (!res) return { status: "saving" };
      if (!res.success || !res.existingWord) return failed(res.message);
      return {
        status: res.isNew ? "added" : "existing",
        item: wordItem(res.existingWord),
      };
    }

    const existingWord = await findExistingWord(stripped);
    if (signal.aborted) return { status: "aborted" };
    if (existingWord) return { status: "existing", item: wordItem(existingWord) };

    // Sentences keep their punctuation, so the exact lookup misses a saved
    // copy typed with different punctuation; the searchable copy of the book
    // catches that before AI is asked again.
    const sentence = text.trim().replace(/\s+/g, " ");
    const existingSentence = await findExistingSentence(sentence);
    if (signal.aborted) return { status: "aborted" };
    if (existingSentence) {
      return { status: "existing", item: sentenceItem(existingSentence) };
    }
    const lookalikeSentence = findExactFeedItem(
      (await searchSentences(stripped)).map(sentenceItem),
      sentence,
    );
    if (signal.aborted) return { status: "aborted" };
    if (lookalikeSentence) {
      return { status: "existing", item: lookalikeSentence };
    }

    const result = await smartLookup(sentence, signal);
    if (signal.aborted) return { status: "aborted" };
    if (!result) return failed();

    if (result.kind === "word") {
      const res = await addWordFromDetails(stripped, result.details);
      if (signal.aborted) return { status: "aborted" };
      if (!res.success || !res.word) return failed(res.message);
      return {
        status: res.existing ? "existing" : "added",
        item: wordItem(res.word),
      };
    }

    const saved = await addTranslatedSentence(
      sentence,
      result.chinese,
      result.keyWords,
    );
    if (signal.aborted) return { status: "aborted" };
    if (!saved) return failed(t("reader.vocab.saveSentenceFailed"));
    return { status: "added", item: sentenceItem(saved) };
  };

  const showExisting = (item: FeedItem) => {
    if ((item.kind === "word" && typeFilter === "sentences") ||
        (item.kind === "sentence" && typeFilter === "words")) setTypeFilter("all");
    setSelected(item);
    setSheetOpen(!isDesktop);
    setToastMessage({
      message:
        item.kind === "word"
          ? <T k="reader.vocab.wordExists" params={{ word: item.word.word }} />
          : <T k="reader.vocab.sentenceExists" />,
      type: "info",
    });
  };

  const submitQuery = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isSubmittingRef.current) return;

    if (CJK_PATTERN.test(trimmed) || !stripEdgePunctuation(trimmed)) {
      setToastMessage({
        message: <T k="reader.vocab.englishOnly" />,
        type: "info",
      });
      return;
    }

    const trigger = document.activeElement;
    const known = findExactFeedItem(
      mergeFeedItems(loadedItems, remoteResults?.key === queryKey ? remoteResults.items : [], selected ? [selected] : []),
      trimmed,
    );
    if (known) {
      showExisting(known);
      const input = smartQueryInputRef.current;
      if (input) {
        settleQueryFocus(
          input,
          { selectAll: true, trigger },
          { isDesktop, sheetOpen: true },
        );
      }
      return;
    }

    queryAbortRef.current?.abort();
    const controller = new AbortController();
    queryAbortRef.current = controller;
    const { signal } = controller;

    if (listRef.current) listRef.current.scrollTop = 0;
    isSubmittingRef.current = true;
    setPendingText(stripEdgePunctuation(trimmed));
    setSubmitError(null);
    let outcome: LookupOutcome = { status: "aborted" };
    try {
      outcome = await lookUpAndSave(trimmed, signal);
    } catch (error) {
      console.error("Smart lookup failed:", error);
      outcome = signal.aborted
        ? { status: "aborted" }
        : {
            status: "failed",
            message: isTranslationServiceError(error)
              ? error.message
              : LOOKUP_FAILED_MESSAGE,
          };
    } finally {
      isSubmittingRef.current = false;
      setPendingText(null);
    }

    if (outcome.status === "aborted") return;
    pendingFocusRef.current = {
      selectAll: outcome.status === "existing",
      trigger,
    };

    if (outcome.status === "saving") {
      queryAbortRef.current = null;
      changeQuery("");
      return;
    }
    if (outcome.status === "failed") {
      setSubmitError(outcome.message);
      setToastMessage({ message: outcome.message, type: "error" });
      return;
    }

    if (outcome.status === "existing") {
      showExisting(outcome.item);
      return;
    }

    const { item } = outcome;
    // On touch screens the detail is a modal sheet; keep the field free so
    // the next word can be typed straight away. The toast confirms the add.
    if (isDesktop) setSelected(item);
    changeQuery("");
    if (item.kind === "word") {
      setToastMessage({
        message: (
          <T k="reader.vocab.wordAdded" params={{ word: item.word.word }} />
        ),
        type: "success",
      });
      includeWord(item.word);
    } else {
      setToastMessage({
        message: <T k="reader.vocab.sentenceAdded" />,
        type: "success",
      });
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitQuery(query);
  };

  // Settle focus once the lookup's result has rendered (detail pane, toast).
  useEffect(() => {
    if (isQuerying) return;
    const request = pendingFocusRef.current;
    const input = smartQueryInputRef.current;
    if (!request || !input) return;
    pendingFocusRef.current = null;
    settleQueryFocus(input, request, {
      isDesktop,
      sheetOpen: sheetOpen && selected !== null,
    });
  }, [isQuerying, isDesktop, selected, sheetOpen]);

  // Add a key word from a sentence's chips to the vocabulary book
  const handleAddKeyWord = useCallback(
    async (word: string) => {
      const response = await lookupOrAddWord(word);
      if (response.success && response.isNew && response.existingWord) {
        setToastMessage({
          message: <T k="reader.vocab.wordAdded" params={{ word }} />,
          type: "success",
        });
        includeWord(response.existingWord);
        return { success: true };
      }
      if (response.success && !response.isNew) {
        setToastMessage({
          message: <T k="reader.vocab.wordExists" params={{ word }} />,
          type: "info",
        });
        return { success: true, existed: true };
      }
      setToastMessage({
        message: response.message || (
          <T k="reader.vocab.addFailed" />
        ),
        type: "error",
      });
      return { success: false, message: response.message };
    },
    [lookupOrAddWord, includeWord],
  );

  const confirmDelete = async () => {
    if (!pendingDelete) return;

    const isDeletedItem = (item: FeedItem) =>
      item.kind === pendingDelete.kind && feedItemId(item) === pendingDelete.id;

    setIsDeleting(true);
    try {
      if (pendingDelete.kind === "word") {
        const result = await deleteWord(pendingDelete.id);
        if (!result.success) {
          throw new Error(result.message || "Failed to delete word");
        }
      } else {
        const result = await deleteSentence(pendingDelete.id);
        if (!result.success) {
          throw new Error(result.message || "Failed to delete sentence");
        }
      }
      // The hooks drop the item from the loaded lists; search results fetched
      // before the delete still hold a copy.
      setRemoteResults(
        (prev) =>
          prev && {
            ...prev,
            items: prev.items.filter((item) => !isDeletedItem(item)),
          },
      );
      if (selected && isDeletedItem(selected)) {
        setSelected(null);
      }
      setToastMessage({
        message: (
          <T
            k={
              pendingDelete.kind === "word"
                ? "reader.vocab.wordDeleted"
                : "reader.vocab.sentenceDeleted"
            }
          />
        ),
        type: "success",
      });
    } catch (error) {
      console.error("Error deleting item:", error);
      setToastMessage({
        message: <T k="reader.vocab.deleteFailed" />,
        type: "error",
      });
      return;
    } finally {
      setIsDeleting(false);
    }
    setPendingDelete(null);
  };

  const handleLoadMore = useCallback(async () => {
    if (pageFailed || loading || isLoadingMore || sentencesLoading || !mergedFeed.hasMore) return;
    await Promise.all(
      mergedFeed.advance.map((stream) =>
        stream === "words" ? loadMore() : loadMoreSentences(),
      ),
    );
  }, [pageFailed, loading, isLoadingMore, sentencesLoading, mergedFeed, loadMore, loadMoreSentences]);

  // Infinite scroll using IntersectionObserver (more efficient than scroll events)
  useEffect(() => {
    const element = loadMoreRef.current;
    if (!element || pageFailed || isSearchActive || !mergedFeed.hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (
          entry.isIntersecting &&
          mergedFeed.hasMore &&
          !isLoadingMore &&
          !sentencesLoading &&
          !loading
        ) {
          void handleLoadMore();
        }
      },
      {
        rootMargin: "100px",
        threshold: 0,
      },
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, [mergedFeed.hasMore, isLoadingMore, sentencesLoading, loading, handleLoadMore, isSearchActive, pageFailed]);

  // The desktop pane follows the visible results. On touch, opening a sheet
  // remains an explicit action, even after a desktop-to-mobile resize.
  const detailRef = useRef<HTMLDivElement>(null);
  const selectedKey = selected && feedItemKey(selected);
  const selectedIndex = useMemo(() => selectedKey
    ? displayItems.findIndex(item => feedItemKey(item) === selectedKey) : -1,
  [displayItems, selectedKey]);
  const currentIndex = selectedIndex >= 0 ? selectedIndex : isDesktop && displayItems.length ? 0 : -1;
  const current = displayItems[currentIndex] ?? (isDesktop ? null : selected);
  const currentKey = current ? feedItemKey(current) : undefined;
  const selectEntry = useCallback((item: FeedItem) => {
    setSelected(item);
    setSheetOpen(!isDesktop);
  }, [isDesktop]);
  const deleteEntry = useCallback((item: FeedItem) => {
    const id = feedItemId(item);
    if (id) setPendingDelete({ id, kind: item.kind });
  }, []);
  const moved = useRef(false);
  useEffect(() => {
    if (detailRef.current) detailRef.current.scrollTop = 0;
    if (moved.current) {
      listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: "nearest" });
      moved.current = false;
    }
  }, [currentKey]);
  const moveEntry = (step: number) => {
    const next = displayItems[currentIndex + step];
    if (!next) return;
    moved.current = true;
    selectEntry(next);
    if (!isSearchActive && currentIndex + step >= displayItems.length - 3) void handleLoadMore();
  };
  const navigation = currentIndex >= 0 ? (
    <EntryNavigation index={currentIndex} total={displayItems.length}
      more={!isSearchActive && mergedFeed.hasMore} onMove={moveEntry} />
  ) : null;
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented || pendingDelete || (!isDesktop && sheetOpen)) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        smartQueryInputRef.current?.focus();
        smartQueryInputRef.current?.select();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [isDesktop, pendingDelete, sheetOpen]);

  const showingSearch = searchItems !== null;
  const isInitialLoading =
    !showingSearch && displayItems.length === 0 &&
    ((typeFilter !== "sentences" && loading && words.length === 0) ||
      (typeFilter !== "words" && sentencesLoading && sentences.length === 0));

  const typedText = stripEdgePunctuation(query);

  const emptyCopyKey: MessageKey =
    typeFilter === "sentences"
      ? "reader.vocab.empty.sentences"
      : typeFilter === "words"
        ? "reader.vocab.empty.words"
        : "reader.vocab.empty.all";

  // What Enter will do with the current text, so it never reads as a filter.
  const renderQueryStatus = (): ReactNode => {
    if (pendingText !== null) {
      return (
        <>
          <span className="loading loading-spinner loading-xs shrink-0 text-accent" />
          <span className="truncate text-accent">
            <T k="reader.vocab.status.pending" params={{ text: pendingText }} />
          </span>
        </>
      );
    }
    if (submitError) {
      return (
        <>
          <CircleAlert className="size-3.5 shrink-0 text-error" aria-hidden="true" />
          <span className="truncate text-error">{toRetryHint(submitError, t)}</span>
        </>
      );
    }
    if (!isSearchActive) {
      return (
        <span className="truncate">
          <T k="reader.vocab.status.idle" />
        </span>
      );
    }
    if (!isEnglishQuery) {
      return (
        <span className="truncate">
          <T k="reader.vocab.status.chinese" />
        </span>
      );
    }
    if (!canAdd) {
      return (
        <span className="truncate">
          <T k="reader.vocab.status.needEnglish" />
        </span>
      );
    }
    if (exactMatch) {
      return (
        <>
          <CircleCheck className="size-3.5 shrink-0 text-success" aria-hidden="true" />
          <span className="truncate">
            <T
              k="reader.vocab.status.exists"
              params={{
                text:
                  exactMatch.kind === "word"
                    ? exactMatch.word.word
                    : exactMatch.sentence.english,
              }}
            />
          </span>
        </>
      );
    }
    return (
      <>
        <CornerDownLeft className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">
          <T k="reader.vocab.status.enterToAdd" params={{ text: typedText }} />
        </span>
      </>
    );
  };

  const hintInDetail = isDesktop && !current && canAdd && !exactMatch && !book.cards.length;
  const rowProps = {
    root: listRef, selectedKey: currentKey, levelOf,
    onSelect: selectEntry, onDelete: deleteEntry,
  };
  const closeSheet = () => {
    setSelected(null);
    setSheetOpen(false);
  };

  return (
    <div className="mx-auto flex h-[calc(100dvh-3.5rem-2rem)] max-w-[1520px] flex-col md:h-[calc(100dvh-3.5rem-3rem)]"
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === "Escape" && event.target === smartQueryInputRef.current) {
          event.preventDefault();
          changeQuery("");
          return;
        }
        if (!isDesktop || pendingDelete || (event.target !== smartQueryInputRef.current &&
          (event.target as HTMLElement).closest("input, textarea, select, [contenteditable]"))) return;
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          moveEntry(event.key === "ArrowUp" ? -1 : 1);
        }
      }}>
      {toastMessage && (
        <Toast
          message={toastMessage.message}
          type={toastMessage.type}
          onClose={closeToast}
        />
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row lg:gap-4">
        {/* List pane */}
        <aside className="flex min-h-0 min-w-0 flex-1 flex-col lg:w-[36%] lg:min-w-72 lg:max-w-[26rem] lg:flex-none">
          {/* Compact toolbar */}
          <div className="shrink-0 space-y-2">
            <div>
              <form className="flex gap-2" onSubmit={handleSubmit}>
                <div className="relative min-w-0 flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <input
                    ref={smartQueryInputRef}
                    id={smartQueryFieldId}
                    // A search field, not a login form: keeps iOS from offering
                    // passwords, addresses and cards above the keyboard.
                    type="search"
                    placeholder={t("reader.vocab.inputPlaceholder")}
                    aria-label={t("reader.vocab.inputPlaceholder")}
                    aria-describedby={smartQueryStatusId}
                    className={`${toolbarFieldClass} w-full pl-9 [&::-webkit-search-cancel-button]:appearance-none ${query ? "pr-11" : ""}`}
                    value={query}
                    onChange={(e) => changeQuery(e.target.value)}
                    // readOnly (not disabled) so the field keeps focus while querying
                    readOnly={isQuerying}
                    aria-busy={isQuerying}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    enterKeyHint="search"
                  />
                  {query && !isQuerying && (
                    <button
                      type="button"
                      className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      onClick={() => {
                        changeQuery("");
                        smartQueryInputRef.current?.focus();
                      }}
                      aria-label={t("reader.vocab.clearInput")}
                      title={t("reader.vocab.clearInput")}
                    >
                      <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  className={toolbarPrimaryButtonClass + " gap-1 px-3"}
                  disabled={isQuerying || !canAdd}
                  aria-label={t(exactMatch ? "reader.vocab.open" : "reader.vocab.addLabel")}
                  title={t(exactMatch ? "reader.vocab.open" : "reader.vocab.addTitle")}
                >
                  {isQuerying ? (
                    <span className="loading loading-spinner loading-xs" />
                  ) : (
                    <>
                      {exactMatch ? <ArrowUpRight className="size-4" /> : <Plus className="size-4" />}
                      <T k={exactMatch ? "reader.vocab.open" : "reader.vocab.add"} />
                    </>
                  )}
                </button>
              </form>
              <p
                aria-live="polite"
                id={smartQueryStatusId}
                className="mt-1 flex h-5 min-w-0 items-center gap-1.5 px-1 text-xs text-muted-foreground"
              >
                {renderQueryStatus()}
                {!query && <kbd className="ml-auto hidden shrink-0 rounded border border-border-hairline px-1 text-[10px] lg:block"
                  title={t("reader.vocab.searchShortcut")}>{navigator.platform?.includes("Mac") ? "⌘ K" : "Ctrl K"}</kbd>}
              </p>
            </div>

            <div className="flex gap-1 rounded-xl border border-border-hairline bg-base-200/70 p-1">
              {TYPE_FILTERS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg px-1 text-sm font-medium transition-colors lg:min-h-8 ${
                    typeFilter === value
                      ? "bg-base-100 text-accent shadow-sm"
                      : "text-muted-foreground hover:bg-accent-tint hover:text-accent"
                  }`}
                  onClick={() => { setTypeFilter(value); if (listRef.current) listRef.current.scrollTop = 0; }}
                  aria-pressed={typeFilter === value}
                >
                  {value === "all" ? <Library className="size-4" /> : value === "words" ?
                    <BookOpen className="size-4" /> : <TextSearch className="size-4" />}
                  <T k={label} />
                </button>
              ))}
            </div>
          </div>

          {/* Scrollable list */}
          {pageFailed && (
            <div role="alert" className="mt-2 flex items-center justify-between rounded-lg border border-error/20 bg-error/5 px-3 text-sm">
              <T k="reader.vocab.loadError" />
              <button type="button" className="btn btn-ghost min-h-11 text-accent" onClick={retryPages}>
                <T k="reader.lookup.retry" />
              </button>
            </div>
          )}
          <div ref={listRef} className="mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 [scroll-padding-top:2.25rem] [overflow-anchor:none]">
            {!hintInDetail && canAdd && !exactMatch && !book.cards.length && <BookHint text={typedText} key={typedText} />}
            {book.cards.map(card => (
              <LookupResultCard key={card.id} item={card} showChinese={showChineseTranslation}
                onDismiss={id => {
                  if (card.status === "loading") queryAbortRef.current?.abort();
                  book.dismiss(id);
                }} disableLayoutAnimation />
            ))}
            {/* Initial loading */}
            {isInitialLoading && (
              <div className="space-y-2 py-1">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-12 rounded-lg bg-base-300/60 animate-pulse" />
                ))}
              </div>
            )}

            {/* Empty: nothing saved for this filter */}
            {!pageFailed && !book.cards.length && !isInitialLoading && !showingSearch && displayItems.length === 0 && (
              <div className="rounded-xl surface-card p-6 text-center">
                <BookOpen className="mx-auto mb-3 size-7 text-accent" aria-hidden="true" />
                <p className="text-sm text-muted-foreground">
                  <T k={emptyCopyKey} />
                </p>
              </div>
            )}

            {/* Saved items matching the text (relevance order) */}
            {!isInitialLoading && showingSearch && (
              <div className="space-y-1">
                <h2 className="flex items-center justify-between gap-2 px-2 pb-1 text-xs font-semibold text-muted-foreground">
                  <span>
                    <T k="reader.vocab.searchResults" />
                  </span>
                  <span className="flex items-center gap-1 font-normal">
                    {isSearching && (
                      <span className="loading loading-spinner loading-xs" />
                    )}
                    {isSearching ? (
                      <T k="reader.vocab.searchingSaved" />
                    ) : (
                      <T
                        k="reader.vocab.resultCount"
                        params={{ count: displayItems.length }}
                      />
                    )}
                  </span>
                </h2>
                {searchFailed && (
                  <div role="alert" className="flex items-center justify-between gap-2 rounded-lg bg-error/5 px-3 text-sm">
                    <T k="reader.vocab.searchError" />
                    <button type="button" className="btn btn-ghost min-h-11 text-accent"
                      onClick={() => setSearchAttempt(value => value + 1)}>
                      <T k="reader.lookup.retry" />
                    </button>
                  </div>
                )}
                {displayItems.length > 0 ? (
                  <BookRows {...rowProps} first items={displayItems} />
                ) : isSearching || isQuerying || searchFailed ? null : (
                  <div className="px-2 py-4 text-center">
                    {!isDesktop && (
                      <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                        <T k="reader.vocab.noMatch" params={{ query: query.trim() }} />
                      </p>
                    )}
                    {canAdd && (
                      <button
                        type="button"
                        className={`${toolbarPrimaryButtonClass} mt-4 max-w-full`}
                        onClick={() => void submitQuery(query)}
                        disabled={isQuerying}
                      >
                        {isQuerying ? (
                          <span className="loading loading-spinner loading-xs" />
                        ) : (
                          <span className="truncate">
                            <T
                              k="reader.vocab.lookupAndAddText"
                              params={{ text: typedText }}
                            />
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Date groups as rows */}
            {!isInitialLoading && !showingSearch && displayItems.length > 0 && (
              <div className="space-y-4">
                {feedGroups.map((group, index) => (
                  <div key={group.date}>
                    <h2 className="sticky top-0 z-10 mb-1 flex h-8 items-center gap-2 bg-background px-2 text-xs font-semibold text-muted-foreground">
                      <span className="size-1.5 rounded-full bg-accent/60" />
                      {group.date}
                      <span className="rounded-full bg-base-200 px-1.5 py-0.5 text-[10px] font-normal">
                        {group.items.length}
                      </span>
                    </h2>
                    <BookRows {...rowProps} items={group.items} first={index === 0} />
                  </div>
                ))}
                <div ref={loadMoreRef} className="py-4 text-center">
                  {mergedFeed.hasMore && (isLoadingMore || sentencesLoading) && (
                    <span className="loading loading-spinner loading-md text-primary" />
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Detail pane (desktop only) */}
        <section className="hidden min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border-hairline bg-base-100 shadow-soft lg:flex">
          <div className="flex min-h-12 items-center justify-between border-b border-border-hairline px-5 text-sm font-medium text-muted-foreground">
            <span className="flex items-center gap-2"><BookOpen className="size-4 text-accent" /><T k="reader.vocab.title" /></span>
            {navigation}
          </div>
          <div ref={detailRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto max-w-3xl p-5 xl:p-8">
              {isDesktop && (current?.kind === "word" ? (
                <WordDetailPanel
                  key={current.word.id}
                  word={current.word}
                  onUpdateWord={updateWord}
                  onRegenerateWordDetails={regenerateWordDetails}
                  availableTags={availableTags}
                  onTagEditorOpen={loadAllTags}
                  cefr={levelOf(current.word.word)}
                />
              ) : current?.kind === "sentence" ? (
                <SentenceDetailPanel
                  key={current.sentence.id}
                  sentence={current.sentence}
                  onAddKeyWord={handleAddKeyWord}
                />
              ) : (
                <>
                  {hintInDetail && <BookHint text={typedText} key={typedText} large />}
                  <div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground">
                    {isInitialLoading || isSearching || isQuerying ? (
                      <span className="loading loading-spinner text-accent" />
                    ) : isSearchActive ? (
                      <p className="[overflow-wrap:anywhere]">
                        <T k={searchFailed ? "reader.vocab.searchError" : "reader.vocab.noMatch"} params={{ query: query.trim() }} />
                      </p>
                    ) : (
                      <>
                        <BookOpen className="size-8 text-accent/60" />
                        <T k={pageFailed ? "reader.vocab.loadError" : emptyCopyKey} />
                      </>
                    )}
                  </div>
                </>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Mobile / tablet: detail as a modal sheet */}
      {!isDesktop && sheetOpen && current?.kind === "word" && (
        <WordDetail
          word={current.word}
          onClose={closeSheet}
          navigation={navigation}
          onUpdateWord={updateWord}
          onRegenerateWordDetails={regenerateWordDetails}
          availableTags={availableTags}
          onTagEditorOpen={loadAllTags}
          cefr={levelOf(current.word.word)}
        />
      )}
      {!isDesktop && sheetOpen && current?.kind === "sentence" && (
        <SentenceDetail
          sentence={current.sentence}
          onClose={closeSheet}
          navigation={navigation}
          onAddKeyWord={handleAddKeyWord}
        />
      )}

      {/* Delete confirmation */}
      <ConfirmModal
        isOpen={pendingDelete !== null}
        title={
          <T
            k={
              pendingDelete?.kind === "sentence"
                ? "reader.vocab.deleteSentenceTitle"
                : "reader.vocab.deleteWordTitle"
            }
          />
        }
        message={
          <T
            k={
              pendingDelete?.kind === "sentence"
                ? "reader.vocab.deleteSentenceConfirm"
                : "reader.vocab.deleteWordConfirm"
            }
          />
        }
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
        confirmText={<T k="reader.vocab.delete" />}
        confirmVariant="error"
        isLoading={isDeleting}
      />
    </div>
  );
};
