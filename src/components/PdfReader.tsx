import { Highlighter } from "lucide-react";
import { Tooltip } from "./common/Tooltip";
import { selectedPassage, type PdfSource } from "../utils/pdfSentences";
import type { VocabularyWord } from "../types/vocabulary";
import { loadDictionary } from "../utils/quickDictionary";
import { prefetchWord } from "../services/wordLookup";
import { isSingleWord } from "../utils/vocabularySearch";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { logger } from "../utils/logger";
import { usePdfState } from "../hooks/usePdfState";
import { useSpeechState } from "../hooks/useSpeechState";
import { useTextSelection } from "../hooks/useTextSelection";
import { usePdfWorker } from "../hooks/usePdfWorker";
import type { LookupItem } from "../hooks/useLookupQueue";
import { useWordBookLookup } from "../hooks/useWordBookLookup";
import type { LookupSource } from "../services/textLookup";
import { useRecentWords } from "../hooks/useRecentWords";
import { useAuth } from "../hooks/useAuth";
import { useSettings } from "../hooks/useSettings";
import { useVocabularySearch } from "../hooks/useVocabularySearch";
import { SaveToSpeakingButton } from "./PdfReader/SaveToSpeakingButton";
import { UploadArea } from "./PdfReader/UploadArea";
import { PdfViewer } from "./PdfReader/PdfViewer";
import { SelectionToolbar } from "./PdfReader/SelectionToolbar";
import { WordPanel } from "./PdfReader/WordPanel";
import { WordPanelDock } from "./PdfReader/WordPanelDock";
import { useIsDesktop } from "../hooks/useMediaQuery";
import { BookshelfPicker } from "./common/BookshelfPicker";
import { CloudImport } from "./common/CloudImport";
import { MarkNoteSheet } from "./PdfReader/MarkNoteSheet";
import { MarkToolBar } from "./PdfReader/MarkToolBar";
import { useBookMarks } from "../hooks/useBookMarks";
import { useMarkTool } from "../hooks/useMarkTool";
import type { BookMark, MarkColor } from "../types/bookMark";
import { markCovering, selectedPassages } from "../utils/textMarks";
import { readMarkColor, writeMarkColor } from "../utils/markColorPreference";
import { ToastContainer } from "./common/ToastContainer";
import { useToastQueue } from "../hooks/useToastQueue";
import { BookingRecordsDrawer } from "./PdfReader/BookingRecordsDrawer";
import { useBookingRecords } from "../hooks/useBookingRecords";
import { useLanguage } from "../hooks/useLanguage";
import { T } from "./common/T";

function PdfReader({ source }: { source?: PdfSource }) {
  // Use custom hooks
  usePdfWorker();
  const { t } = useLanguage();

  // Use PDF state from context instead of local hook
  const {
    selectedFile,
    error,
    pdfUrl,
    initialScrollPosition,
    handleFileChange,
    loadPdfFromUrl,
    clearPdfCache,
    saveScrollPosition,
  } = usePdfState();

  const {
    isSpeaking,
    speakingText,
    isLoadingAudio,
    speechSupported,
    speak,
    stopSpeaking,
  } = useSpeechState();

  const { user } = useAuth();

  const {
    vocabularyPanelMode,
    updateVocabularyPanelMode,
  } = useSettings();
  const isDesktop = useIsDesktop();
  const isDocked = vocabularyPanelMode === "docked" && isDesktop;

  const toggleVocabularyPanelMode = useCallback(
    () =>
      updateVocabularyPanelMode(
        vocabularyPanelMode === "docked" ? "floating" : "docked",
      ),
    [vocabularyPanelMode, updateVocabularyPanelMode],
  );

  // The panel's search and expansion state lives here, above both shells, so
  // switching modes or crossing the lg breakpoint — which swaps one shell for
  // the other — no longer discards a half-typed query or an expanded row.
  const { query, setQuery, results, isSearching, clearSearch } =
    useVocabularySearch();
  const [expandedWordId, setExpandedWordId] = useState<string | null>(null);
  const [shouldFocusSearch, setShouldFocusSearch] = useState(false);

  const handleToggleExpandedWord = useCallback((wordId: string) => {
    setExpandedWordId((previous) => (previous === wordId ? null : wordId));
  }, []);

  const handleSearchFocused = useCallback(() => setShouldFocusSearch(false), []);

  const {
    selectedText,
    handleTextSelection,
    clearSelection,
    toolbarPosition,
  } = useTextSelection();

  // A selection belongs to the rendered text layer of one PDF only.
  useEffect(() => {
    clearSelection();
  }, [pdfUrl, clearSelection]);

  useEffect(() => {
    // Previews start in English independently of the full word-book setting.
    if (pdfUrl) void loadDictionary(false);
  }, [pdfUrl]);

  // Let brief selection changes settle before spending a Firestore read.
  const uid = user?.uid;
  const [prefetched, setPrefetched] = useState<VocabularyWord>();
  useEffect(() => {
    if (!uid || !pdfUrl || !isSingleWord(selectedText)) return;
    let release: (() => void) | undefined;
    const timer = window.setTimeout(() => {
      release = prefetchWord(uid, selectedText.trim(), setPrefetched);
    }, 80);
    return () => {
      window.clearTimeout(timer);
      release?.();
      setPrefetched(undefined);
    };
  }, [uid, pdfUrl, selectedText]);

  const {
    bookingRecords,
    token: bookingToken,
    isLoading: isLoadingBookingRecords,
    error: bookingRecordsError,
    fetchBookingRecords,
  } = useBookingRecords();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [wordPanelOpen, setWordPanelOpen] = useState(false);
  const [loadingCourseId, setLoadingCourseId] = useState<string | null>(null);

  // Opening the panel to search is what earns the search box focus — not merely
  // mounting a shell, which also happens on a mode toggle or a breakpoint
  // crossing, nor a lookup, where a tablet's keyboard would cover the result.
  const openWordPanel = useCallback(() => {
    if (!wordPanelOpen) setShouldFocusSearch(true);
    setWordPanelOpen(true);
  }, [wordPanelOpen]);

  // Closing discards the session's search — the panel reopens clean, which is
  // the reset the old unmount cleanup used to perform.
  const closeWordPanel = useCallback(() => {
    setWordPanelOpen(false);
    setShouldFocusSearch(false);
    setExpandedWordId(null);
    clearSearch();
  }, [clearSearch]);

  // 打開「課程預約」抽屜時才抓取（lazy）：避免未使用預約功能時的多餘請求與背景 400，
  // 並讓「未設定 OIKID 帳密」的訊息在使用者真正開啟抽屜時才出現。
  useEffect(() => {
    if (drawerOpen) {
      fetchBookingRecords();
    }
  }, [drawerOpen, fetchBookingRecords]);

  // Keyboard shortcut: Cmd/Ctrl+K to toggle the word panel
  useEffect(() => {
    if (!pdfUrl) return;
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        if (wordPanelOpen) closeWordPanel();
        else openWordPanel();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [pdfUrl, wordPanelOpen, openWordPanel, closeWordPanel]);

  // Refs for race condition handling
  const loadingCourseIdRef = useRef<string | null>(null);

  const handleLoadBookingPdf = async (record: { id: string }) => {
    if (!bookingToken || !record.id) return;

    // Track current request to handle race conditions
    const currentCourseId = record.id;
    loadingCourseIdRef.current = currentCourseId;
    setLoadingCourseId(currentCourseId);

    try {
      const url = `https://www.oikid.com/PHP/Review.php?id=${record.id}&token=${bookingToken}`;
      await loadPdfFromUrl(url);
      // Only close drawer if this is still the active request
      if (loadingCourseIdRef.current === currentCourseId) {
        setDrawerOpen(false);
      }
    } catch (error) {
      logger.error("Error loading booking PDF:", error);
      // Only show error if this is still the active request
      if (loadingCourseIdRef.current === currentCourseId) {
        addToast(t("reader.toast.loadCoursePdfFailed"), "error");
      }
    } finally {
      // Only reset loading state if this is still the active request
      if (loadingCourseIdRef.current === currentCourseId) {
        setLoadingCourseId(null);
      }
    }
  };

  const [isClearingCache, setIsClearingCache] = useState(false);

  // Toast queue for multiple notifications
  const { toasts, addToast, removeToast } = useToastQueue(3);

  const { lookups, lookUp, dismissLookup, dismissAll } = useWordBookLookup();

  const recentWords = useRecentWords(wordPanelOpen);

  const handleMarkError = useCallback((action: "load" | "save") =>
    addToast(t(action === "load" ? "reader.marks.loadFailed" : "reader.marks.saveFailed"), "error"), [addToast, t]);
  const bookMarks = useBookMarks(pdfUrl ? selectedFile : null, uid, handleMarkError);
  const markTool = useMarkTool(bookMarks, pdfUrl);
  const { tool, toggle: toggleTool } = markTool;
  const [notedMark, setNotedMark] = useState<BookMark | null>(null);
  const openNote = useCallback((mark: BookMark) => {
    clearSelection();
    setNotedMark(mark);
  }, [clearSelection]);
  // A note being written belongs to the PDF it was opened on.
  const [notedUrl, setNotedUrl] = useState(pdfUrl);
  if (notedUrl !== pdfUrl) {
    setNotedUrl(pdfUrl);
    setNotedMark(null);
  }
  // Also read again when the same word is selected somewhere else.
  const activeMark = useMemo(
    () => selectedText && toolbarPosition ? markCovering(selectedPassages(window.getSelection()), bookMarks.marks) : null,
    [selectedText, toolbarPosition, bookMarks.marks],
  );
  const addMarks = (): BookMark[] => {
    const added = selectedPassages(window.getSelection()).map((passage) => ({
      ...passage, id: crypto.randomUUID(), color: readMarkColor(), note: "", createdAt: Date.now(),
    }));
    added.forEach((mark) => bookMarks.save(mark));
    return added;
  };
  const handleRecolor = (color: MarkColor) => {
    writeMarkColor(color);
    if (activeMark) bookMarks.save({ ...activeMark, color });
  };
  const handleNote = () => {
    const mark = activeMark ?? addMarks()[0];
    if (mark) openNote(mark);
  };
  const handleRemoveMark = () => {
    if (activeMark) bookMarks.remove(activeMark);
    clearSelection();
  };

  const speakSelection = () => {
    if (selectedText) {
      speak(selectedText);
    }
  };

  const startLookUp = (text: string, source?: LookupSource) => {
    const result = lookUp(text, { sourcePdfName: selectedFile?.name, ...source });
    if (result === "duplicate") {
      addToast(t("reader.toast.lookupInProgress", { word: text }), "info");
    } else if (result === "max_reached") {
      addToast(t("reader.toast.queueFull"), "error");
    } else if (result === "not_english") {
      addToast(t("reader.vocab.englishOnly"), "info");
    }
  };

  const lookUpSelection = (text: string) => {
    if (!text) return;
    clearSearch();
    setWordPanelOpen(true);
    const passage = selectedPassage(window.getSelection());
    startLookUp(text, {
      sourcePage: passage?.sourcePage,
      sourceContext: passage?.sourceContext ?? selectedText.trim(),
    });
    clearSelection();
  };

  const handleLookupWord = () => lookUpSelection(selectedText.trim().split(/\s+/)[0]);
  const handleTranslate = () => lookUpSelection(selectedText.trim());

  // Look up text typed directly into the panel's search row
  const handleLookupTyped = (text: string) => {
    if (!text.trim()) return;
    setWordPanelOpen(true);
    startLookUp(text.trim());
  };

  const handleRetryLookup = (item: LookupItem) => {
    dismissLookup(item.id);
    handleLookupTyped(item.word);
  };

  const [lessonBook, setLessonBook] = useState<{ file: File; lessonId: string } | null>(null);
  const openBook = useCallback((file: File, lessonId?: string) => {
    setLessonBook(lessonId ? { file, lessonId } : null);
    handleFileChange(file);
  }, [handleFileChange]);

  // Streaming definition updates must not invalidate PdfViewer's memoized pages.
  const uploadArea = useMemo(() => {
    const handleClearCache = async () => {
      setIsClearingCache(true);
      try {
        await clearPdfCache();
        addToast(t("reader.toast.cacheCleared"), "success");
      } catch (error) {
        logger.error("Error clearing cache:", error);
        addToast(t("reader.toast.clearCacheFailed"), "error");
      } finally {
        setIsClearingCache(false);
      }
    };
    return (
      <UploadArea
        selectedFile={selectedFile}
        speechSupported={speechSupported}
        variant={pdfUrl ? "toolbar" : "card"}
        onFileChange={event => handleFileChange(event.target.files?.[0] ?? null)}
        onDrop={event => {
          event.preventDefault();
          handleFileChange(event.dataTransfer.files?.[0] ?? null);
        }}
        onDragOver={event => event.preventDefault()}
        onClearCache={pdfUrl ? handleClearCache : undefined}
        isClearingCache={isClearingCache}
      />
    );
  }, [selectedFile, speechSupported, pdfUrl, handleFileChange, clearPdfCache, isClearingCache, addToast, t]);

  const cloudImport = useCallback((iconOnly: boolean) => (
    <CloudImport iconOnly={iconOnly}
      className={iconOnly ? "btn btn-ghost btn-sm btn-square pointer-coarse:size-11" : "btn btn-ghost min-h-11 gap-2"}
      onFiles={([file]) => openBook(file)} onError={(message) => addToast(message, "error")} />
  ), [openBook, addToast]);

  const headerActions = useMemo(() => (
    <div className="flex flex-wrap items-center gap-2">
      {uploadArea}
      <BookshelfPicker iconOnly className="btn btn-ghost btn-sm btn-square pointer-coarse:size-11" onPick={openBook} />
      {cloudImport(true)}
      {selectedFile && (
        <SaveToSpeakingButton file={selectedFile} onNotify={addToast}
          lessonId={lessonBook?.file === selectedFile ? lessonBook.lessonId : undefined} />
      )}
      {bookMarks.ready && (
        <Tooltip content={t("reader.marks.highlight")} position="bottom">
          <button type="button" aria-label={t("reader.marks.highlight")} aria-pressed={!!tool}
            onClick={() => { clearSelection(); toggleTool(); }}
            className="btn btn-ghost btn-sm btn-square pointer-coarse:size-11 aria-pressed:bg-accent-tint aria-pressed:text-accent">
            <Highlighter size={18} aria-hidden />
          </button>
        </Tooltip>
      )}
      {bookMarks.unsaved && (
        <span role="status" className="text-xs text-warning-content bg-warning/30 rounded-md px-2 py-1">{t("reader.marks.unsaved")}</span>
      )}
    </div>
  ), [uploadArea, selectedFile, openBook, cloudImport, lessonBook, addToast, bookMarks.ready, bookMarks.unsaved, tool, toggleTool, clearSelection, t]);

  // One prop bag, one source of truth: whichever shell is mounted receives the
  // exact same panel state.
  const wordPanelProps = {
    canDock: isDesktop,
    lookups,
    onDismiss: dismissLookup,
    onDismissAll: dismissAll,
    onSpeak: speak,
    onLookupWord: handleLookupTyped,
    onRetry: handleRetryLookup,
    recentWords,
    onClose: closeWordPanel,
    onToggleMode: toggleVocabularyPanelMode,
    query,
    onQueryChange: setQuery,
    searchResults: results,
    isSearching,
    expandedWordId,
    onToggleExpandedWord: handleToggleExpandedWord,
    shouldFocusSearch,
    onSearchFocused: handleSearchFocused,
  };

  return (
    <div className="relative flex h-[calc(100dvh-var(--reader-chrome-h))] w-full flex-col">

      {source && source.uid === uid && source.filename !== selectedFile?.name && (
        <p className="px-3 py-2 text-sm text-base-content/70" role="status">
          <T k="reader.source.open" params={{ file: source.filename, page: source.page }} />
        </p>
      )}
      {/* Upload Area — the page's drop target until a PDF is
          open, after which the same controls live in the viewer's header row
          so the reader spends its height on the page instead of on a second
          bar. */}
      {!pdfUrl && (
        <div className="relative shrink-0">
          {uploadArea}
          <BookshelfPicker className="btn btn-ghost min-h-11 gap-2" onPick={openBook} />
          {cloudImport(false)}
        </div>
      )}

      {/* Booking Records Drawer */}
      <BookingRecordsDrawer
        isOpen={drawerOpen}
        bookingRecords={bookingRecords}
        loadingCourseId={loadingCourseId}
        isLoading={isLoadingBookingRecords}
        error={bookingRecordsError}
        onClose={() => setDrawerOpen(false)}
        onSelectRecord={handleLoadBookingPdf}
        onRetry={fetchBookingRecords}
      />

      {/* Error Alert - macOS HIG style */}
      {error && (
        <div className="shrink-0 rounded-lg bg-error/10 border border-error/20 px-4 py-3 mb-6">
          <p className="text-sm text-error">{error}</p>
        </div>
      )}

      {/* Selection Toolbar */}
      {pdfUrl && (
        <SelectionToolbar
          showChinese={false}
          saved={prefetched?.userId === uid ? prefetched : undefined}
          selectedText={selectedText}
          onSpeak={speakSelection}
          onTranslate={handleTranslate}
          onClear={clearSelection}
          onAddToVocabulary={handleLookupWord}
          position={toolbarPosition}
          marks={bookMarks.ready ? {
            active: activeMark?.color ?? null, onRecolor: handleRecolor, onNote: handleNote, onRemove: handleRemoveMark,
          } : undefined}
        />
      )}

      {tool && (
        <MarkToolBar tool={tool} onChange={markTool.choose} canUndo={markTool.canUndo} onUndo={markTool.undo}
          onDone={markTool.stop} raised={isSpeaking || isLoadingAudio} />
      )}
      {notedMark && (
        <MarkNoteSheet key={notedMark.id} mark={notedMark} onSave={bookMarks.save} onClose={() => setNotedMark(null)} />
      )}

      {/* PDF is published as soon as its blob is available. */}
      {pdfUrl && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 lg:flex-row lg:items-stretch">
          <div className="min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl border border-border-hairline bg-base-100 shadow-elevated">
            <PdfViewer
              url={pdfUrl}
              source={source && uid === source.uid && source.filename === selectedFile?.name ? source : undefined}
              onSpeak={speak}
              onTextSelection={handleTextSelection}
              isLoadingAudio={isLoadingAudio}
              isSpeaking={isSpeaking}
              speakingText={speakingText}
              initialScrollPosition={initialScrollPosition}
              onScrollPositionChange={saveScrollPosition}
              marks={bookMarks.marks}
              onOpenNote={openNote}
              markTool={tool}
              // Left out while reading: new functions would redraw every page.
              onHighlight={tool ? markTool.highlight : undefined}
              onErase={tool ? markTool.erase : undefined}
              headerActions={headerActions}
            />
          </div>

          {isDocked && wordPanelOpen && <WordPanelDock {...wordPanelProps} />}
        </div>
      )}

      {/* Stop Speech Button — bottom-left so it clears the centre selection toolbar and the right-corner word-panel FAB */}
      {(isSpeaking || isLoadingAudio) && (
        <div className="fixed bottom-6 left-6 z-50 lg:left-[calc(var(--app-sidebar-w)+1.5rem)]">
          <button
            type="button"
            onClick={stopSpeaking}
            disabled={isLoadingAudio}
            className="flex items-center gap-2 h-10 px-4 rounded-xl text-sm font-medium border border-error/30 text-error bg-base-100/90 backdrop-blur-xl shadow-floating hover:bg-error/10 active:scale-[0.98] transition-all duration-200 disabled:opacity-50"
          >
            {isLoadingAudio ? (
              <>
                <span className="loading loading-spinner loading-xs"></span>
                <T k="reader.speech.generating" />
              </>
            ) : (
              <>
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-4 w-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M9 10a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1v-4z"
                  />
                </svg>
                <T k="reader.speech.stop" />
              </>
            )}
          </button>
        </div>
      )}

      {/* Word Panel Trigger Button — opens the unified lookup + vocabulary panel */}
      {pdfUrl && !wordPanelOpen && !tool && (
        <button
          type="button"
          onClick={openWordPanel}
          className="fixed right-6 bottom-6 z-40 w-12 h-12 rounded-full flex items-center justify-center bg-base-100/90 backdrop-blur-xl border border-border-hairline shadow-floating hover:scale-105 hover:text-accent active:scale-[0.98] transition-all duration-200"
          aria-label={t("reader.openWordBook")}
        >
          <div className="relative">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 19.5v-15A2.5 2.5 0 016.5 2H20v20H6.5a2.5 2.5 0 010-5H20" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 2v7l2.5-2L14 9V2" />
            </svg>
            {lookups.length > 0 && (
              <span className="absolute -top-2 -right-2 badge badge-xs badge-accent">
                {lookups.length}
              </span>
            )}
          </div>
        </button>
      )}

      {/* Floating shell — used when the user prefers it, or below the lg breakpoint */}
      {!isDocked && wordPanelOpen && <WordPanel {...wordPanelProps} />}

      {/* Toast Notifications */}
      <ToastContainer toasts={toasts} onRemove={removeToast} />
    </div>
  );
}

export default PdfReader;
