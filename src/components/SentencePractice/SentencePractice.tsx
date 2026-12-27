import { CirclePlay, CircleStop, Copy, Trash2 } from "lucide-react";
import {
  useState,
  useEffect,
  useCallback,
  useRef,
  forwardRef,
  type ReactNode,
} from "react";
import {
  Reorder,
  useDragControls,
  AnimatePresence,
  motion,
} from "framer-motion";
import { useSentencePractice } from "../../hooks/useSentencePractice";
import { useSpeeches } from "../../hooks/useSpeeches";
import { useSpeechState } from "../../hooks/useSpeechState";
import { SpeechActionButton } from "./SpeechActionButton";
import { useLanguage } from "../../hooks/useLanguage";
import { T } from "../common/T";
import { SentenceInput } from "./SentenceInput";
import { SentenceCard } from "./SentenceCard";
import { CopySentenceButton } from "./CopySentenceButton";
import { ClickableWords } from "./ClickableWords";
import { SpeechDemo } from "./SpeechDemo";
import { SpeechDownload } from "./SpeechDownload";
import { SpeechSwitcher } from "./SpeechSwitcher";
import { SpeechTitle } from "./SpeechTitle";
import { Toast } from "../common/Toast";
import { ConfirmModal } from "../common/ConfirmModal";
import type { PracticeSentence } from "../../types/sentencePractice";

// Wrapper component to handle individual drag controls for each sentence
interface ReorderableSentenceCardProps {
  sentence: PracticeSentence;
  onEdit: (
    id: string,
    newEnglish: string,
  ) => Promise<{ success: boolean; message?: string }>;
  onDelete: (id: string) => Promise<{ success: boolean; message?: string }>;
  getWordDefinition: (
    word: string,
    signal?: AbortSignal,
  ) => Promise<string | null>;
  isProcessing: boolean;
  isCurrentlyPlaying: boolean;
  isEditing: boolean;
  onEditingChange: (isEditing: boolean) => void;
  onDragEnd: () => void;
}

const ReorderableSentenceCard = forwardRef<
  HTMLDivElement,
  ReorderableSentenceCardProps
>(
  (
    {
      sentence,
      onEdit,
      onDelete,
      getWordDefinition,
      isProcessing,
      isCurrentlyPlaying,
      isEditing,
      onEditingChange,
      onDragEnd,
    },
    ref,
  ) => {
    const dragControls = useDragControls();

    return (
      // Each card's backdrop filter traps the word popover's z-index, so lift
      // the whole card above its later siblings while a popover is open.
      <div ref={ref} className="relative has-[[data-word-popover]]:z-20">
        <Reorder.Item
          key={sentence.id}
          value={sentence}
          onDragEnd={onDragEnd}
          dragListener={false}
          dragControls={dragControls}
          drag={!isEditing}
        >
          <SentenceCard
            sentence={sentence}
            onEdit={onEdit}
            onDelete={onDelete}
            getWordDefinition={getWordDefinition}
            isProcessing={isProcessing}
            isCurrentlyPlaying={isCurrentlyPlaying}
            onEditingChange={onEditingChange}
            dragControls={dragControls}
          />
        </Reorder.Item>
      </div>
    );
  },
);

export const SentencePractice = () => {
  const {
    speeches,
    wordCounts,
    defaultSpeechId,
    changeDefault,
    currentSpeechId,
    setCurrentSpeechId,
    create: createSpeech,
    duplicate: duplicateSpeech,
    rename: renameSpeech,
    updateTitle: updateSpeechTitle,
    remove: removeSpeech,
  } = useSpeeches();

  const {
    sentences,
    setSentences,
    loading,
    isLoadingMore,
    isProcessing,
    hasMore,
    loadMore,
    parseAndTranslate,
    editSentence,
    deleteSentence,
    clearAll,
    getWordDefinition,
    reorderSentences,
  } = useSentencePractice(currentSpeechId);

  const currentSpeech = speeches.find((speech) => speech.id === currentSpeechId);
  const { isLoadingAudio, stopSpeaking, speakAsync } = useSpeechState();
  const { t } = useLanguage();

  const [toastMessage, setToastMessage] = useState<{
    message: ReactNode;
    type: "success" | "error" | "info";
  } | null>(null);

  const [clearTargetSpeechId, setClearTargetSpeechId] = useState<string | null>(
    null,
  );
  const [showInputPanel, setShowInputPanel] = useState(false);
  const reorderDraftsRef = useRef<Map<string, PracticeSentence[]>>(new Map());

  // Track which sentence is being edited to disable drag
  const [editingSentenceId, setEditingSentenceId] = useState<string | null>(
    null,
  );

  // Play-all state. Playback is driven by a SINGLE effect keyed on
  // `currentPlayingIndex` (the source of truth), so at most one sentence ever
  // plays at a time. Prev/Next just move the index; the effect stops the
  // in-flight audio and plays the new sentence.
  //
  // The previous implementation had two independent drivers — a for-loop in
  // handlePlayAll AND the prev/next handlers — each calling speakAsync. Because
  // stopSpeaking() let the loop's awaited speakAsync resolve without cancelling
  // the loop, navigating spawned overlapping playbacks (many voices at once).
  const [isPlayingAll, setIsPlayingAll] = useState(false);
  const [currentPlayingIndex, setCurrentPlayingIndex] = useState(-1);

  // Start at the first sentence, or stop if already playing.
  const handlePlayAll = useCallback(() => {
    if (sentences.length === 0) return;
    if (isPlayingAll) {
      setIsPlayingAll(false);
      setCurrentPlayingIndex(-1);
      stopSpeaking();
      return;
    }
    setIsPlayingAll(true);
    setCurrentPlayingIndex(0);
  }, [sentences.length, isPlayingAll, stopSpeaking]);

  // Manual navigation: only move the index. The playback effect below reacts to
  // the change — stopping the current audio and starting the new sentence — so
  // navigation can never produce overlapping speech.
  const handlePrevSentence = useCallback(() => {
    setCurrentPlayingIndex((index) => (index > 0 ? index - 1 : index));
  }, []);

  const handleNextSentence = useCallback(() => {
    setCurrentPlayingIndex((index) =>
      index >= 0 && index < sentences.length - 1 ? index + 1 : index,
    );
  }, [sentences.length]);

  // Single playback driver: speak the current sentence, then auto-advance.
  // Re-runs on every index change (including Prev/Next); its cleanup stops the
  // in-flight speech before the next run starts, guaranteeing no overlap.
  useEffect(() => {
    if (!isPlayingAll) return;
    if (currentPlayingIndex < 0 || currentPlayingIndex >= sentences.length) {
      return;
    }

    let cancelled = false;

    (async () => {
      try {
        await speakAsync(sentences[currentPlayingIndex].english);
      } catch (err) {
        console.error("Speech error:", err);
      }
      // A newer index (Prev/Next), Stop, or unmount superseded this run.
      if (cancelled) return;

      // Natural end of this sentence → brief pause, then advance.
      if (currentPlayingIndex < sentences.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (cancelled) return;
        setCurrentPlayingIndex((index) => index + 1);
      } else {
        setIsPlayingAll(false);
        setCurrentPlayingIndex(-1);
      }
    })();

    return () => {
      cancelled = true;
      stopSpeaking();
    };
  }, [isPlayingAll, currentPlayingIndex, sentences, speakAsync, stopSpeaking]);

  useEffect(() => {
    if (currentSpeechId) {
      reorderDraftsRef.current.set(currentSpeechId, sentences);
    }
  }, [currentSpeechId, sentences]);

  // Handle reorder with optimistic update and Firestore persistence. Keep a
  // draft per speech so an old drag-end callback can never persist another
  // speech's newly rendered list.
  const handleReorder = (reorderedList: PracticeSentence[]) => {
    if (currentSpeechId) {
      reorderDraftsRef.current.set(currentSpeechId, reorderedList);
    }
    // Update local state immediately for smooth drag experience
    setSentences(reorderedList);
  };

  // Save order to Firestore when drag ends
  const handleReorderComplete = async () => {
    if (!currentSpeechId) return;
    const reorderedList =
      reorderDraftsRef.current.get(currentSpeechId) ?? sentences;
    const result = await reorderSentences(reorderedList);
    if (!result.success) {
      setToastMessage({
        message: result.message || (
          <T k="practice.sentence.reorderFailed" />
        ),
        type: "error",
      });
    }
  };

  const handleSubmit = async (text: string) => {
    const result = await parseAndTranslate(text);

    if (result.success) {
      setToastMessage({
        message: result.message || (
          <T k="practice.sentence.success" />
        ),
        type: "success",
      });
    } else {
      setToastMessage({
        message: result.message || (
          <T k="practice.sentence.processFailed" />
        ),
        type: "error",
      });
    }

    return result.success;
  };

  const handleEdit = async (id: string, newEnglish: string) => {
    const result = await editSentence(id, newEnglish);

    if (result.success && result.translationFailed) {
      setToastMessage({
        message: <T k="practice.sentence.msg.updatedNoTranslation" />,
        type: "info",
      });
    } else if (result.success) {
      setToastMessage({
        message: <T k="practice.sentence.updated" />,
        type: "success",
      });
    } else {
      setToastMessage({
        message: result.message || (
          <T k="practice.sentence.updateFailed" />
        ),
        type: "error",
      });
    }

    return result;
  };

  const handleDelete = async (id: string) => {
    const result = await deleteSentence(id);

    if (result.success) {
      setToastMessage({
        message: <T k="practice.sentence.deleted" />,
        type: "info",
      });
    } else {
      setToastMessage({
        message: result.message || (
          <T k="practice.sentence.deleteFailed" />
        ),
        type: "error",
      });
    }

    return result;
  };

  const handleClearAll = async () => {
    if (!clearTargetSpeechId) return;
    const result = await clearAll(clearTargetSpeechId);
    setClearTargetSpeechId(null);

    if (result.success) {
      setToastMessage({
        message: <T k="practice.sentence.cleared" />,
        type: "info",
      });
    } else {
      setToastMessage({
        message: result.message || (
          <T k="practice.sentence.clearFailed" />
        ),
        type: "error",
      });
    }
  };

  return (
    <div className="max-w-4xl mx-auto pb-8">
      {/* Toast Notification */}
      {toastMessage && (
        <Toast
          message={toastMessage.message}
          type={toastMessage.type}
          onClose={() => setToastMessage(null)}
        />
      )}

      {/* A backdrop filter would trap the version menu and its fixed dismiss layer inside this card. */}
      <div className="surface-card rounded-2xl p-4 sm:p-5 md:p-6 mb-6 backdrop-filter-none">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-4">
            <div className="flex-1 min-w-0">
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight flex items-center gap-2">
                ✍️ <T k="practice.sentence.title" />
              </h1>
              <p className="text-muted-foreground mt-1">
                <T k="practice.sentence.subtitle" />
              </p>
              <div className="relative mt-3 flex items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  <T k="practice.sentence.version" />
                </span>
                <SpeechSwitcher
                  speeches={speeches}
                  wordCounts={wordCounts}
                  defaultSpeechId={defaultSpeechId}
                  onChangeDefault={changeDefault}
                  currentSpeechId={currentSpeechId}
                  onSelect={setCurrentSpeechId}
                  onCreate={async (name) => {
                    await createSpeech(name);
                  }}
                  onDuplicate={async (id, name) => {
                    await duplicateSpeech(id, name);
                  }}
                  onRename={async (id, name) => {
                    await renameSpeech(id, name);
                  }}
                  onDelete={async (id) => {
                    await removeSpeech(id);
                  }}
                />
              </div>
              {currentSpeech && (
                <SpeechTitle
                  key={currentSpeech.id}
                  speech={currentSpeech}
                  onSave={(title) => updateSpeechTitle(currentSpeech.id, title)}
                  onError={() => setToastMessage({
                    message: <T k="practice.speech.titleFailed" />,
                    type: "error",
                  })}
                />
              )}
            </div>
            {sentences.length > 0 && (
              <div className="flex flex-wrap gap-2 shrink-0">
                <SpeechActionButton
                  icon={Copy}
                  label={t("practice.sentence.copyAll")}
                  className="btn-outline btn-secondary"
                  onClick={() => {
                    const allSentences = sentences
                      .map((s) => s.english)
                      .join("\n");
                    navigator.clipboard.writeText(allSentences).then(() => {
                      setToastMessage({
                        message: (
                          <T k="practice.sentence.copiedAll" />
                        ),
                        type: "success",
                      });
                    });
                  }}
                />
                {currentSpeech && (
                  <SpeechDownload
                    key={currentSpeech.id}
                    speech={currentSpeech}
                    disabled={loading || isProcessing || editingSentenceId !== null}
                    onError={() => setToastMessage({
                      message: <T k="practice.sentence.downloadFailed" />,
                      type: "error",
                    })}
                  />
                )}
                <SpeechActionButton
                  icon={isPlayingAll ? CircleStop : CirclePlay}
                  label={t(isPlayingAll ? "practice.sentence.stopPlaying" : "practice.sentence.playAll")}
                  className={isPlayingAll ? "btn-warning" : "btn-primary"}
                  onClick={handlePlayAll}
                  disabled={isLoadingAudio}
                />
                <SpeechActionButton
                  icon={Trash2}
                  label={t("practice.sentence.clearAll")}
                  alignEnd
                  className="btn-outline btn-error"
                  onClick={() => setClearTargetSpeechId(currentSpeechId)}
                  disabled={isProcessing || !currentSpeechId}
                />
              </div>
            )}
        </div>
        {currentSpeech && sentences.length > 0 && (
          <SpeechDemo
            key={currentSpeech.id}
            speech={currentSpeech}
            disabled={loading || isProcessing || isPlayingAll || editingSentenceId !== null}
          />
        )}
      </div>

      {/* Add Sentence Button */}
      {!showInputPanel && (
        <div className="mb-6">
          <button
            type="button"
            onClick={() => setShowInputPanel(true)}
            className="btn btn-primary w-full active:scale-[0.98]"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 4v16m8-8H4"
              />
            </svg>
            <T k="practice.sentence.add" />
          </button>
        </div>
      )}

      {/* Input Area */}
      <SentenceInput
        onSubmit={handleSubmit}
        isProcessing={isProcessing}
        isOpen={showInputPanel}
        onClose={() => setShowInputPanel(false)}
      />

      {/* Sentence List */}
      <div className="space-y-4">
        {loading && sentences.length === 0 ? (
          <div className="flex justify-center py-12">
            <span className="loading loading-spinner loading-lg text-primary"></span>
          </div>
        ) : sentences.length === 0 ? (
          <div className="surface-card rounded-2xl">
            <div className="flex flex-col items-center text-center py-12 px-4">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-16 w-16 text-muted-foreground/50"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                />
              </svg>
              <h3 className="text-lg font-semibold text-muted-foreground mt-4">
                <T k="practice.sentence.emptyTitle" />
              </h3>
              <p className="text-sm text-muted-foreground/70">
                <T k="practice.sentence.emptyHint" />
              </p>
            </div>
          </div>
        ) : (
          <>
            <Reorder.Group
              axis="y"
              values={sentences}
              onReorder={handleReorder}
              className="space-y-4"
            >
              {sentences.map((sentence, index) => (
                <ReorderableSentenceCard
                  key={sentence.id}
                  sentence={sentence}
                  onEdit={handleEdit}
                  onDelete={handleDelete}
                  getWordDefinition={getWordDefinition}
                  isProcessing={isProcessing}
                  isCurrentlyPlaying={
                    isPlayingAll && currentPlayingIndex === index
                  }
                  isEditing={editingSentenceId === sentence.id}
                  onEditingChange={(isEditing) =>
                    setEditingSentenceId(isEditing ? sentence.id! : null)
                  }
                  onDragEnd={handleReorderComplete}
                />
              ))}
            </Reorder.Group>

            {/* Load More Button */}
            {hasMore && (
              <div className="flex justify-center pt-4">
                <button
                  type="button"
                  onClick={loadMore}
                  disabled={isLoadingMore}
                  className="btn btn-outline btn-primary active:scale-[0.98]"
                >
                  {isLoadingMore ? (
                    <>
                      <span className="loading loading-spinner loading-sm"></span>
                      <T k="practice.sentence.loadingMore" />
                    </>
                  ) : (
                    <T k="practice.sentence.loadMore" />
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Clear All Confirm Modal */}
      <ConfirmModal
        isOpen={clearTargetSpeechId !== null}
        title={<T k="practice.sentence.clearTitle" />}
        message={(() => {
          const name = speeches.find(
            (speech) => speech.id === clearTargetSpeechId,
          )?.name;
          return name !== undefined ? (
            <T k="practice.sentence.clearMessage" params={{ name }} />
          ) : (
            <T k="practice.sentence.clearMessageUnnamed" />
          );
        })()}
        confirmText={<T k="practice.sentence.clearAll" />}
        cancelText={<T k="practice.sentence.cancel" />}
        confirmVariant="error"
        onConfirm={handleClearAll}
        onCancel={() => setClearTargetSpeechId(null)}
      />

      {/* Fullscreen Playback Overlay */}
      <AnimatePresence>
        {isPlayingAll &&
          currentPlayingIndex >= 0 &&
          sentences[currentPlayingIndex] && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="fixed inset-y-0 left-0 right-0 z-50 flex flex-col bg-base-200/80 backdrop-blur-2xl backdrop-saturate-150 lg:left-[var(--app-sidebar-w)]"
            >
              {/* Header with progress */}
              <div className="flex justify-between items-center p-4 sm:p-6">
                <div className="mr-auto text-lg sm:text-xl font-medium text-muted-foreground tabular-nums">
                  {currentPlayingIndex + 1} / {sentences.length}
                </div>
                <CopySentenceButton
                  key={currentPlayingIndex}
                  text={sentences[currentPlayingIndex].english}
                />
                <button
                  type="button"
                  onClick={handlePlayAll}
                  className="btn btn-circle btn-ghost btn-lg active:scale-[0.98]"
                  title={t("practice.sentence.close")}
                  aria-label={t("practice.sentence.close")}
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-6 w-6"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </button>
              </div>

              {/* Main content - centered sentence */}
              <div className="flex-1 flex items-center justify-center px-4 sm:px-8 md:px-16">
                <motion.div
                  key={currentPlayingIndex}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  transition={{ duration: 0.3 }}
                  className="text-center max-w-4xl w-full"
                >
                  {/* English sentence - maximized */}
                  <div className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-bold text-base-content leading-relaxed mb-6 sm:mb-8">
                    <ClickableWords
                      text={sentences[currentPlayingIndex].english}
                      getWordDefinition={getWordDefinition}
                    />
                  </div>
                  {/* Chinese translation */}
                  <p className="text-lg sm:text-xl md:text-2xl text-muted-foreground">
                    {sentences[currentPlayingIndex].chinese}
                  </p>
                </motion.div>
              </div>

              {/* Navigation controls */}
              <div className="flex justify-center items-center gap-4 p-6 sm:p-8">
                {/* Previous button */}
                <button
                  type="button"
                  onClick={handlePrevSentence}
                  disabled={currentPlayingIndex <= 0}
                  className="btn btn-circle btn-ghost btn-lg disabled:opacity-30 active:scale-[0.98]"
                  title={t("practice.sentence.prev")}
                  aria-label={t("practice.sentence.prev")}
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-8 w-8"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M15 19l-7-7 7-7"
                    />
                  </svg>
                </button>

                {/* Stop button (center) */}
                <button
                  type="button"
                  onClick={handlePlayAll}
                  className="btn btn-circle btn-warning btn-xl shadow-floating active:scale-[0.98]"
                  title={t("practice.sentence.stopPlaying")}
          aria-label={t("practice.sentence.stopPlaying")}
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-10 w-10"
                    fill="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <rect x="6" y="6" width="12" height="12" rx="1" />
                  </svg>
                </button>

                {/* Next button */}
                <button
                  type="button"
                  onClick={handleNextSentence}
                  disabled={currentPlayingIndex >= sentences.length - 1}
                  className="btn btn-circle btn-ghost btn-lg disabled:opacity-30 active:scale-[0.98]"
                  title={t("practice.sentence.next")}
                  aria-label={t("practice.sentence.next")}
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-8 w-8"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 5l7 7-7 7"
                    />
                  </svg>
                </button>
              </div>
            </motion.div>
          )}
      </AnimatePresence>

      {/* Fixed floating stop button (fallback for when overlay isn't visible) */}
      {isPlayingAll && (
        <button
          type="button"
          onClick={handlePlayAll}
          className="fixed bottom-6 right-6 btn btn-circle btn-lg btn-warning shadow-floating z-40 sm:hidden active:scale-[0.98]"
          title={t("practice.sentence.stopPlaying")}
          aria-label={t("practice.sentence.stopPlaying")}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-6 w-6"
            fill="currentColor"
            viewBox="0 0 24 24"
          >
            <rect x="6" y="6" width="12" height="12" rx="1" />
          </svg>
        </button>
      )}
    </div>
  );
};

export default SentencePractice;
