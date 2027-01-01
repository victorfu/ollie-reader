import { CirclePlay, CircleStop, Copy, Info, Pencil, Plus, Trash2 } from "lucide-react";
import {
  useState,
  useEffect,
  useRef,
  forwardRef,
  type ReactNode,
} from "react";
import {
  Reorder,
  useDragControls,
} from "framer-motion";
import { useSentencePractice } from "../../hooks/useSentencePractice";
import { useSpeeches } from "../../hooks/useSpeeches";
import { useVocabulary } from "../../hooks/useVocabulary";
import type { LookupOrAddWord } from "../../hooks/useLookupQueue";
import { useSentencePlayback } from "../../hooks/useSentencePlayback";
import { useShowChinese } from "../../hooks/useShowChinese";
import type { PlaybackPhase } from "./PlaybackStatus";
import { SpeechActionButton } from "./SpeechActionButton";
import { useLanguage } from "../../hooks/useLanguage";
import { T } from "../common/T";
import { SentenceInput } from "./SentenceInput";
import { CopySpeechButton } from "./CopySpeechButton";
import { SentenceCard } from "./SentenceCard";
import { SpeechDemo } from "./SpeechDemo";
import { SpeechDownload } from "./SpeechDownload";
import { SpeechMenu, SpeechMenuItem } from "./SpeechMenu";
import { SpeechSwitcher } from "./SpeechSwitcher";
import { SpeechTitleEditor } from "./SpeechTitleEditor";
import { Toast } from "../common/Toast";
import { ConfirmModal } from "../common/ConfirmModal";
import type { PracticeSentence } from "../../types/sentencePractice";
import { loadDictionary } from "../../utils/quickDictionary";
import { speechDisplayTitle } from "../../utils/speechTitle";

// Wrapper component to handle individual drag controls for each sentence
interface ReorderableSentenceCardProps {
  sentence: PracticeSentence;
  onEdit: (
    id: string,
    newEnglish: string,
  ) => Promise<{ success: boolean; message?: string }>;
  onDelete: (id: string) => Promise<{ success: boolean; message?: string }>;
  lookupWord: LookupOrAddWord;
  isProcessing: boolean;
  isCurrentlyPlaying: boolean;
  phase: PlaybackPhase;
  onPlay: () => void;
  onPlayFrom: () => void;
  onRegenerate: () => void;
  onCopy: () => void;
  onInsertAfter: () => void;
  isEditing: boolean;
  editLocked: boolean;
  onMove: (delta: number) => void;
  onEditingChange: (isEditing: boolean) => void;
  onDragEnd: () => void;
  showChinese: boolean;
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
      lookupWord,
      isProcessing,
      isCurrentlyPlaying,
      phase,
      onPlay,
      onPlayFrom,
      onRegenerate,
      onCopy,
      onInsertAfter,
      isEditing,
      editLocked,
      onMove,
      onEditingChange,
      onDragEnd,
      showChinese,
    },
    ref,
  ) => {
    const dragControls = useDragControls();

    return (
      // Lift the transformed reorder item above its siblings while a definition is open,
      // and above the floating add button while its menu is open.
      <div ref={ref} className="relative has-[[data-word-popover]]:z-20 has-[[aria-expanded=true]]:z-40">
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
            lookupWord={lookupWord}
            isProcessing={isProcessing}
            isCurrentlyPlaying={isCurrentlyPlaying}
            phase={phase}
            onPlay={onPlay}
            onPlayFrom={onPlayFrom}
            onRegenerate={onRegenerate}
            onCopy={onCopy}
            onInsertAfter={onInsertAfter}
            isEditing={isEditing}
            editLocked={editLocked}
            onMove={onMove}
            onEditingChange={onEditingChange}
            dragControls={dragControls}
            showChinese={showChinese}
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
    saveSentence,
    editSentence,
    deleteSentence,
    clearAll,
    reorderSentences,
  } = useSentencePractice(currentSpeechId);

  const { lookupOrAddWord: lookupWord } = useVocabulary();

  // Show an offline meaning while the word book entry is fetched or generated.
  useEffect(() => { void loadDictionary(true); }, []);

  const currentSpeech = speeches.find((speech) => speech.id === currentSpeechId);
  const [showChinese, setShowChinese] = useShowChinese(currentSpeech?.userId);
  const { t } = useLanguage();

  const [toastMessage, setToastMessage] = useState<{
    message: ReactNode;
    type: "success" | "error" | "info";
  } | null>(null);

  const [clearTargetSpeechId, setClearTargetSpeechId] = useState<string | null>(
    null,
  );
  const [inputError, setInputError] = useState<ReactNode>(null);
  const [inputTarget, setInputTarget] = useState<{ owner: string; afterId?: string } | null>(null);
  const owner = JSON.stringify([currentSpeech?.userId, currentSpeechId]);
  if (inputTarget && inputTarget.owner !== owner) setInputTarget(null);

  function openInput(afterId?: string) {
    setInputError(null);
    setInputTarget({ owner, afterId });
  }
  const reorderDraftsRef = useRef<Map<string, PracticeSentence[]>>(new Map());

  const menuTrigger = useRef<HTMLButtonElement>(null);
  const voiceInfoTrigger = useRef<HTMLButtonElement>(null);
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  if (editingTitleId && editingTitleId !== currentSpeechId) setEditingTitleId(null);

  // Only a sentence still in this version can own the editor.
  const [editingSentenceId, setEditingSentenceId] = useState<string | null>(
    null,
  );

  if (editingSentenceId && !sentences.some(line => line.id === editingSentenceId)) {
    setEditingSentenceId(null);
  }

  const {
    index: currentPlayingIndex, all: isPlayingAll, phase, paused,
    togglePause, onLookupChange, toggleLine, playFrom, regenerate, toggleAll: handlePlayAll, navigate,
  } = useSentencePlayback(currentSpeech, sentences);

  const prefetchedPage = useRef<string | null>(null);
  // Prefetch before reaching the end of a paginated script during playback.
  useEffect(() => {
    const cursor = sentences.at(-1)?.id;
    if (!isPlayingAll) prefetchedPage.current = null;
    if (isPlayingAll && cursor && cursor !== prefetchedPage.current &&
        hasMore && !isLoadingMore && currentPlayingIndex >= sentences.length - 3) {
      prefetchedPage.current = cursor;
      void loadMore();
    }
  }, [isPlayingAll, hasMore, isLoadingMore, currentPlayingIndex, sentences, loadMore]);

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

  const moveSentence = (index: number, delta: number) => {
    const target = index + delta;
    if (!sentences[target]) return;
    const next = [...sentences];
    [next[index], next[target]] = [next[target], next[index]];
    handleReorder(next);
    void handleReorderComplete();
  };

  const handleSubmit = async (text: string) => {
    setInputError(null);
    const result = await saveSentence(text, () => {
      setToastMessage({
        message: <T k="practice.sentence.msg.addedNoTranslation" />,
        type: "info",
      });
    }, inputTarget?.afterId);

    if (result.success) {
      setToastMessage({
        message: result.message || (
          <T k="practice.sentence.success" />
        ),
        type: "success",
      });
    } else {
      setInputError(result.message || <T k="practice.sentence.processFailed" />);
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

  const copyText = async (text: string, copied: "practice.speech.titleCopied" | "practice.sentence.copied") => {
    try {
      await navigator.clipboard.writeText(text);
      setToastMessage({ type: "success", message: <T k={copied} /> });
    } catch {
      setToastMessage({ type: "error", message: <T k="practice.sentence.copyFailed" /> });
    }
  };

  return (
    <div className="max-w-4xl mx-auto pb-[calc(6rem+env(safe-area-inset-bottom))]">
      {/* Toast Notification */}
      {toastMessage && (
        <Toast
          message={toastMessage.message}
          type={toastMessage.type}
          onClose={() => setToastMessage(null)}
        />
      )}

      {/* A backdrop filter would trap the version menu and its fixed dismiss layer inside this card. */}
      <div className="surface-card bg-base-100 @container mb-4 rounded-2xl p-3 backdrop-filter-none sm:px-4">
        <h1 className="sr-only"><T k="practice.sentence.title" /></h1>
        <div className="flex items-start gap-1">
          <div className="min-w-0 flex-1">
            {currentSpeech && editingTitleId === currentSpeech.id ? (
              <SpeechTitleEditor
                key={currentSpeech.id}
                speech={currentSpeech}
                onSave={(title) => updateSpeechTitle(currentSpeech.id, title)}
                onError={() => setToastMessage({
                  message: <T k="practice.speech.titleFailed" />,
                  type: "error",
                })}
                onClose={() => {
                  setEditingTitleId(null);
                  menuTrigger.current?.focus();
                }}
              />
            ) : (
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
            )}
          </div>
          {currentSpeech && (
            <SpeechMenu
              key={JSON.stringify([currentSpeech.userId, currentSpeech.id])}
              label={t("practice.speech.more")}
              triggerRef={menuTrigger}
            >
              {(close) => (
                <>
                  <SpeechMenuItem
                    icon={Pencil}
                    label={t(currentSpeech.title?.trim() ? "practice.speech.editTitle" : "practice.speech.setTitle")}
                    onClick={() => {
                      close();
                      setEditingTitleId(currentSpeech.id);
                    }}
                  />
                  <SpeechMenuItem
                    icon={Copy}
                    label={t("practice.speech.copyTitle")}
                    onClick={() => {
                      close();
                      void copyText(speechDisplayTitle(currentSpeech), "practice.speech.titleCopied");
                    }}
                  />
                  {sentences.length > 0 && (
                    <>
                      <div className="my-1 border-t border-border-hairline" />
                      <CopySpeechButton
                        speech={currentSpeech}
                        sentences={sentences}
                        hasMore={hasMore}
                        onResult={success => {
                          close();
                          setToastMessage({
                            type: success ? "success" : "error",
                            message: t(success ? "practice.sentence.copiedAll" : "practice.sentence.copyAllFailed"),
                          });
                        }}
                      />
                      <SpeechDownload
                        speech={currentSpeech}
                        disabled={loading || isProcessing || editingSentenceId !== null}
                        onDone={close}
                        onError={() => setToastMessage({
                          message: <T k="practice.sentence.downloadFailed" />,
                          type: "error",
                        })}
                      />
                      <div className="my-1 border-t border-border-hairline" />
                      <SpeechMenuItem
                        icon={Trash2}
                        label={t("practice.sentence.clearAll")}
                        danger
                        disabled={isProcessing}
                        onClick={() => {
                          close();
                          setClearTargetSpeechId(currentSpeech.id);
                        }}
                      />
                    </>
                  )}
                </>
              )}
            </SpeechMenu>
          )}
        </div>
        {sentences.length === 0 && (
          <p className="mt-1 text-sm text-muted-foreground">
            <T k="practice.sentence.subtitle" />
          </p>
        )}
        {currentSpeech && sentences.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border-hairline pt-3">
            <div className="grid w-full grid-cols-3 gap-2 @md:flex @md:w-auto">
              <SpeechActionButton
                icon={isPlayingAll ? CircleStop : CirclePlay}
                label={t(isPlayingAll ? "practice.sentence.stopPlaying" : "practice.sentence.playAll")}
                className={isPlayingAll ? "btn-warning" : "btn-primary"}
                onClick={handlePlayAll}
              />
              <SpeechDemo
                key={JSON.stringify([currentSpeech.userId, currentSpeech.id])}
                speech={currentSpeech}
                hasMore={hasMore}
                sequence={{
                  index: isPlayingAll ? currentPlayingIndex : -1,
                  sentences, phase, paused, togglePause, onLookupChange, navigate, stop: handlePlayAll, lookupWord,
                }}
                disabled={loading || isProcessing || isPlayingAll || editingSentenceId !== null}
              />
            </div>
            <div className="ml-auto flex items-center gap-1">
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm whitespace-nowrap sm:pointer-fine:min-h-9">
                <input
                  type="checkbox"
                  role="switch"
                  className="toggle toggle-sm toggle-neutral"
                  checked={showChinese}
                  onChange={event => setShowChinese(event.target.checked)}
                />
                <T k="practice.sentence.showChinese" />
              </label>
              <SpeechMenu label={t("practice.sentence.voiceInfo")} icon={Info} triggerRef={voiceInfoTrigger}>
                {() => <p className="p-2 text-sm leading-relaxed"><T k="practice.sentence.voiceInfoText" /></p>}
              </SpeechMenu>
            </div>
          </div>
        )}
      </div>

      {!isPlayingAll && (
        <button
          type="button"
          aria-label={t("practice.sentence.add")}
          aria-haspopup="dialog"
          disabled={!currentSpeech || loading}
          onClick={() => openInput()}
          className="btn btn-primary fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 size-14 rounded-full p-0 shadow-floating sm:right-6 sm:bottom-[calc(1.5rem+env(safe-area-inset-bottom))]"
        >
          <Plus size={24} aria-hidden />
        </button>
      )}

      <SentenceInput
        key={owner}
        afterText={sentences.find(line => line.id === inputTarget?.afterId)?.english}
        error={inputError}
        onSubmit={handleSubmit}
        isProcessing={isProcessing}
        isOpen={inputTarget !== null}
        onClose={() => setInputTarget(null)}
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
                  lookupWord={lookupWord}
                  isProcessing={isProcessing}
                  isCurrentlyPlaying={currentPlayingIndex === index && phase !== "failed"}
                  phase={currentPlayingIndex === index ? phase : undefined}
                  onPlay={() => toggleLine(index)}
                  onPlayFrom={() => playFrom(index)}
                  onRegenerate={() => regenerate(index)}
                  onCopy={() => void copyText(sentence.english, "practice.sentence.copied")}
                  onInsertAfter={() => openInput(sentence.id)}
                  isEditing={editingSentenceId === sentence.id}
                  editLocked={editingSentenceId !== null}
                  onMove={delta => moveSentence(index, delta)}
                  onEditingChange={(isEditing) =>
                    setEditingSentenceId(active => {
                      if (isEditing) return sentence.id!;
                      return active === sentence.id ? null : active;
                    })
                  }
                  onDragEnd={handleReorderComplete}
                  showChinese={showChinese}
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

    </div>
  );
};

export default SentencePractice;
