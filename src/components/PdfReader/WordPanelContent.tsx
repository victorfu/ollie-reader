import { memo, useRef, useEffect } from "react";
import type React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useSettings } from "../../hooks/useSettings";
import type { FloatingPanelResult } from "../../hooks/useFloatingPanel";
import type { LookupItem } from "../../hooks/useLookupQueue";
import type { VocabularyWord } from "../../types/vocabulary";
import type { VocabularyPanelMode } from "../../types/pdf";
import { LookupResultCard } from "./LookupResultCard";
import { useLanguage } from "../../hooks/useLanguage";
import { T } from "../common/T";
import { DefinitionList } from "../common/DefinitionList";

// --- Inline SVG Icons ---

const BookMarkedIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 19.5v-15A2.5 2.5 0 016.5 2H20v20H6.5a2.5 2.5 0 010-5H20" />
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 2v7l2.5-2L14 9V2" />
  </svg>
);

const SearchIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
  </svg>
);

const SpeakerIcon = ({ className = "w-3.5 h-3.5" }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
  </svg>
);

const XIcon = ({ className = "w-3.5 h-3.5" }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
  </svg>
);

const ChevronDownIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 9l-7 7-7-7" />
  </svg>
);

const ReturnIcon = ({ className = "w-3.5 h-3.5" }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 10l-5 5 5 5" />
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 4v7a4 4 0 01-4 4H4" />
  </svg>
);

const DockRightIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <rect x="3" y="4" width="18" height="16" rx="2" strokeWidth={1.5} />
    <path strokeLinecap="round" strokeWidth={1.5} d="M15 4v16" />
  </svg>
);

const FloatWindowIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <rect x="3" y="4" width="18" height="16" rx="2" strokeWidth={1.5} />
    <rect x="11" y="11" width="8" height="6" rx="1.5" strokeWidth={1.5} fill="currentColor" fillOpacity="0.15" />
  </svg>
);

// --- Saved word detail (expanded inline) ---

const WordDetail = memo(
  ({
    word,
    onSpeak,
    showChinese,
  }: {
    word: VocabularyWord;
    onSpeak?: (text: string) => void;
    showChinese: boolean;
  }) => {
    return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className="overflow-hidden"
    >
      <div className="pt-2 space-y-2">
        <DefinitionList word={word} showChinese={showChinese} onSpeak={onSpeak} />

        {/* Tags */}
        {word.tags.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-1">
            {word.tags.map((tag) => (
              <span key={tag} className="badge badge-xs badge-ghost">
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    </motion.div>
    );
  },
);

WordDetail.displayName = "WordDetail";

// --- Saved word row (compact, expandable) ---

const SavedWordItem = memo(
  ({
    word,
    isExpanded,
    onToggle,
    onSpeak,
    showChinese,
  }: {
    word: VocabularyWord;
    isExpanded: boolean;
    onToggle: () => void;
    onSpeak?: (text: string) => void;
    showChinese: boolean;
  }) => {
    const { t } = useLanguage();
    return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.15 }}
      onClick={onToggle}
      className={`rounded-lg border border-border-hairline p-2.5 cursor-pointer transition-colors ${
        isExpanded
          ? "border-l-4 border-l-accent bg-accent-tint"
          : "hover:bg-base-200/60"
      }`}
    >
      {/* Compact header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {word.emoji && <span className="text-sm">{word.emoji}</span>}
          <span className="font-semibold text-base truncate">{word.word}</span>
          {onSpeak && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSpeak(word.word);
              }}
              className="btn btn-ghost btn-circle size-11 min-h-0 shrink-0 text-accent lg:size-8"
              aria-label={t("reader.speakWord")}
            >
              <SpeakerIcon className="size-4" />
            </button>
          )}
        </div>
        <ChevronDownIcon
          className={`w-3.5 h-3.5 text-base-content/40 shrink-0 transition-transform duration-200 ${
            isExpanded ? "rotate-180" : ""
          }`}
        />
      </div>

      {/* Brief definition preview when collapsed */}
      {!isExpanded && word.definitions.length > 0 && (
        <p className="text-sm text-base-content/60 truncate">
          {showChinese && word.definitions[0].definitionChinese
            ? word.definitions[0].definitionChinese
            : word.definitions[0].definition || word.definitions[0].definitionChinese}
        </p>
      )}

      {/* Expanded detail */}
      <AnimatePresence initial={false}>
        {isExpanded && (
          <WordDetail word={word} onSpeak={onSpeak} showChinese={showChinese} />
        )}
      </AnimatePresence>
    </motion.div>
    );
  },
);

SavedWordItem.displayName = "SavedWordItem";

// --- Panel content (shared by the floating and docked shells) ---

/**
 * Everything both shells forward untouched. Search and expansion state is owned
 * by `PdfReader` so a mode toggle or a breakpoint crossing — which swaps one
 * shell for the other — cannot wipe a half-typed query or an expanded row.
 */
export interface WordPanelSharedProps {
  /** False below the `lg` breakpoint, where docking is unavailable. */
  canDock: boolean;
  lookups: LookupItem[];
  onDismiss: (id: string) => void;
  onDismissAll: () => void;
  onSpeak?: (text: string) => void;
  onLookupWord: (word: string) => void;
  onRetry: (item: LookupItem) => void;
  /** Newest saved words, listed while nothing is being searched. */
  recentWords: VocabularyWord[];
  onClose: () => void;
  onToggleMode: () => void;
  query: string;
  onQueryChange: (value: string) => void;
  searchResults: VocabularyWord[] | null;
  isSearching: boolean;
  expandedWordId: string | null;
  onToggleExpandedWord: (wordId: string) => void;
  /** Set while the panel is opening; cleared through `onSearchFocused`. */
  shouldFocusSearch: boolean;
  onSearchFocused: () => void;
}

export interface WordPanelContentProps extends WordPanelSharedProps {
  mode: VocabularyPanelMode;
  /** Only supplied by the floating shell; the docked header must not drag. */
  dragHandleProps?: FloatingPanelResult["dragHandleProps"];
  disableItemLayoutAnimation: boolean;
}

export const WordPanelContent = memo(
  ({
    mode,
    canDock,
    lookups,
    onDismiss,
    onDismissAll,
    onSpeak,
    onLookupWord,
    onRetry,
    recentWords,
    onClose,
    onToggleMode,
    query,
    onQueryChange,
    searchResults,
    isSearching,
    expandedWordId,
    onToggleExpandedWord,
    shouldFocusSearch,
    onSearchFocused,
    dragHandleProps,
    disableItemLayoutAnimation,
  }: WordPanelContentProps) => {
    const { t } = useLanguage();
    const listRef = useRef<HTMLDivElement>(null);
    const newestId = lookups[0]?.id;
    useEffect(() => {
      if (newestId && listRef.current) listRef.current.scrollTop = 0;
    }, [newestId]);
    const inputRef = useRef<HTMLInputElement>(null);
    const { showChineseTranslation, updateShowChineseTranslation } = useSettings();

    const isDocked = mode === "docked";

    // Focus the search box only when the panel genuinely opens. The request is
    // owned by the parent, so remounting this component to swap shells no
    // longer yanks focus out of whatever the user was doing.
    useEffect(() => {
      if (!shouldFocusSearch) return;
      const timer = setTimeout(() => {
        inputRef.current?.focus();
        onSearchFocused();
      }, 100);
      return () => clearTimeout(timer);
    }, [shouldFocusSearch, onSearchFocused]);

    const handleLookupSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      const word = query.trim();
      if (!word) return;
      onLookupWord(word);
    };

    const trimmedQuery = query.trim();
    const normalizedQuery = trimmedQuery.toLowerCase();
    const hasCompleted = lookups.some((l) => l.status !== "loading");

    // Queue cards: all of them when idle, or only those matching the term when
    // searching — keeps the merged list focused on what was typed.
    const visibleLookups = trimmedQuery
      ? lookups.filter((l) => l.word.toLowerCase().includes(normalizedQuery))
      : lookups;

    const savedResults = [
      ...recentWords.filter(w => w.word.toLowerCase().startsWith(normalizedQuery)),
      ...(searchResults ?? []),
    ].filter((w, i, all) => all.findIndex(other => other.id === w.id) === i);
    const exactSavedMatch = savedResults.some(
      (w) => w.word.toLowerCase() === normalizedQuery,
    );
    const queryInQueue = lookups.some(
      (l) =>
        l.type === "word" &&
        l.status !== "error" &&
        l.word.toLowerCase() === normalizedQuery,
    );

    // Saved matches, de-duplicated against any queue card for the same word so a
    // freshly looked-up word never shows twice.
    const visibleSaved = (trimmedQuery ? savedResults : recentWords).filter(
      (w) =>
        !visibleLookups.some(
          (l) =>
            l.type === "word" &&
            l.word.toLowerCase() === w.word.toLowerCase(),
        ),
    );

    // Offer to look the typed term up as a new word unless it's already saved or
    // already being looked up.
    const showLookupCTA =
      Boolean(trimmedQuery) && !exactSavedMatch && !queryInQueue;
    const showLandingHint =
      !trimmedQuery && lookups.length === 0 && recentWords.length === 0;
    const showNoSavedHint =
      Boolean(trimmedQuery) &&
      !isSearching &&
      searchResults !== null &&
      visibleSaved.length === 0 &&
      visibleLookups.length === 0;

    return (
      <>
        {/* Header — a drag handle in floating mode only */}
        <div
          data-testid="panel-header"
          {...(isDocked ? {} : (dragHandleProps ?? {}))}
          className="flex items-center justify-between py-1.5 pl-4 pr-2 border-b border-border-hairline shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <BookMarkedIcon className="w-4 h-4 text-accent shrink-0" />
            <span className="font-semibold text-base truncate">
              <T k="reader.vocab.title" />
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {/* Chinese translation toggle */}
            <label
              className="flex min-h-11 items-center gap-1.5 px-2 cursor-pointer text-sm select-none lg:min-h-9"
              title={
                showChineseTranslation
                  ? t("reader.chineseToggle.hide")
                  : t("reader.chineseToggle.show")
              }
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <span className="text-base-content/70"><T k="reader.panel.chinese" /></span>
              <input
                type="checkbox"
                className="toggle toggle-sm toggle-accent"
                checked={showChineseTranslation}
                onChange={(e) => updateShowChineseTranslation(e.target.checked)}
              />
            </label>
            {/* Docked ⇄ floating mode toggle — hidden where docking cannot
                take effect, so the control never contradicts what it does. */}
            {canDock && (
              <button
                type="button"
                data-testid="panel-mode-toggle"
                onClick={onToggleMode}
                className="btn btn-ghost btn-circle size-11 min-h-0 lg:size-9"
                aria-label={isDocked ? t("reader.panel.toFloating") : t("reader.panel.toDock")}
                title={isDocked ? t("reader.panel.toFloating") : t("reader.panel.toDock")}
              >
                {isDocked ? <FloatWindowIcon /> : <DockRightIcon />}
              </button>
            )}
            <button
              type="button"
              data-testid="panel-close"
              onClick={onClose}
              className="btn btn-ghost btn-circle size-11 min-h-0 lg:size-9"
              aria-label={isDocked ? t("reader.panel.closeSidebar") : t("reader.collapsePanel")}
            >
              <XIcon className="size-4" />
            </button>
          </div>
        </div>

        {/* Unified search box — type to search the book, Enter to look up a new word */}
        <div className="px-3 py-2 border-b border-border-hairline shrink-0">
          <form
            onSubmit={handleLookupSubmit}
            onPointerDown={(e) => e.stopPropagation()}
            className="relative"
          >
            <SearchIcon className="w-4 h-4 text-base-content/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={t("reader.panel.searchPlaceholder")}
              aria-label={t("reader.panel.searchLabel")}
              className="w-full h-11 lg:h-9 rounded-[8px] border border-border-hairline bg-base-200/50 pl-9 pr-9 text-sm placeholder:text-base-content/40 focus:outline-none focus:border-accent/40 focus:ring-2 focus:ring-accent/40 transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  onQueryChange("");
                  inputRef.current?.focus();
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 btn btn-ghost btn-xs btn-circle hover:bg-black/5 dark:hover:bg-white/10"
                aria-label={t("reader.panel.clearSearch")}
              >
                <XIcon className="w-3 h-3" />
              </button>
            )}
          </form>
        </div>

        {/* Merged list */}
        <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
          {/* Lookup CTA — look the typed term up as a new word */}
          {showLookupCTA && (
            <button
              type="button"
              onClick={() => onLookupWord(trimmedQuery)}
              className="flex items-center gap-2 w-full text-left rounded-lg border border-accent/20 bg-accent-tint px-3 py-2.5 text-sm text-accent hover:bg-accent/15 active:scale-[0.99] transition-all duration-200"
            >
              <SearchIcon className="w-4 h-4 shrink-0" />
              <span className="flex-1 truncate">
                <T
                  k="reader.panel.lookupAndAdd"
                  params={{ word: trimmedQuery }}
                />
              </span>
              <ReturnIcon className="w-3.5 h-3.5 shrink-0 opacity-60" />
            </button>
          )}

          {/* Lookup queue */}
          {visibleLookups.length > 0 && (
            <>
              <div className="flex min-h-8 items-center justify-between px-1">
                <p className="text-xs font-medium text-base-content/60">
                  <T k="reader.lookup.title" />
                </p>
                {hasCompleted && (
                  <button
                    type="button"
                    onClick={onDismissAll}
                    title={t("reader.clearAllHint")}
                    className="btn btn-ghost btn-sm min-h-11 font-normal text-base-content/60 lg:min-h-8"
                  >
                    <T k="reader.clearAll" />
                  </button>
                )}
              </div>
              <AnimatePresence initial={false}>
                {visibleLookups.map((item) => (
                  <LookupResultCard
                    key={item.id}
                    item={item}
                    onDismiss={onDismiss}
                    onSpeak={onSpeak}
                    onRetry={onRetry}
                    showChinese={showChineseTranslation}
                    disableLayoutAnimation={disableItemLayoutAnimation}
                  />
                ))}
              </AnimatePresence>
            </>
          )}

          {/* Searching the saved book */}
          {trimmedQuery && isSearching && (
            <div className="flex items-center justify-center gap-2 py-4">
              <span className="loading loading-spinner loading-sm text-accent" />
              <span className="text-sm text-base-content/50">
                <T k="reader.panel.searching" />
              </span>
            </div>
          )}

          {/* Saved vocabulary matches */}
          {visibleSaved.length > 0 && (
            <>
              <p className="px-1 pt-1 text-xs font-medium text-base-content/60">
                <T k={trimmedQuery ? "reader.vocab.title" : "reader.panel.recent"} />
              </p>
              <AnimatePresence initial={false}>
                {visibleSaved.map((word) => (
                  <SavedWordItem
                    key={word.id ?? word.word}
                    word={word}
                    isExpanded={expandedWordId === (word.id ?? word.word)}
                    onToggle={() => onToggleExpandedWord(word.id ?? word.word)}
                    onSpeak={onSpeak}
                    showChinese={showChineseTranslation}
                  />
                ))}
              </AnimatePresence>
            </>
          )}

          {/* No saved match (the CTA above offers to look it up) */}
          {showNoSavedHint && (
            <p className="text-center text-sm text-base-content/40 px-4 py-2">
              <T k="reader.panel.notInBook" params={{ word: trimmedQuery }} />
            </p>
          )}

          {/* Landing state — nothing typed and no active lookups */}
          {showLandingHint && (
            <div className="flex flex-col items-center justify-center h-full text-base-content/40 text-sm text-center px-4">
              <SearchIcon className="w-8 h-8 mb-2 text-base-content/20" />
              <p>
                <T k="reader.panel.landingHint" />
              </p>
            </div>
          )}
        </div>
      </>
    );
  },
);

WordPanelContent.displayName = "WordPanelContent";
