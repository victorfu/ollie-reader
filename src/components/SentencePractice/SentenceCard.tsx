import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CirclePlay, Copy, ListPlus, Pencil, RefreshCw, RotateCcw, Square, Trash2, Volume2 } from "lucide-react";
import type { DragControls } from "framer-motion";
import { PlaybackStatus, type PlaybackPhase } from "./PlaybackStatus";
import { useLanguage } from "../../hooks/useLanguage";
import { T } from "../common/T";
import { SpeechMenu, SpeechMenuItem } from "./SpeechMenu";
import { ClickableWords } from "./ClickableWords";
import type { PracticeSentence } from "../../types/sentencePractice";

interface SentenceCardProps {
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
  isCurrentlyPlaying?: boolean;
  phase?: PlaybackPhase;
  onPlay: () => void;
  onPlayFrom?: () => void;
  onRegenerate?: () => void;
  onCopy: () => void;
  onInsertAfter?: () => void;
  isEditing?: boolean;
  editLocked?: boolean;
  onMove?: (delta: number) => void;
  onEditingChange?: (isEditing: boolean) => void;
  dragControls?: DragControls;
  showChinese?: boolean;
}

export const SentenceCard = ({
  sentence,
  onEdit,
  onDelete,
  getWordDefinition,
  isProcessing,
  isCurrentlyPlaying = false,
  phase,
  onPlay,
  onPlayFrom,
  onRegenerate,
  onCopy,
  onInsertAfter,
  isEditing = false,
  editLocked,
  onMove,
  onEditingChange,
  dragControls,
  showChinese = false,
}: SentenceCardProps) => {
  const { t } = useLanguage();
  const [deletion, setDeletion] = useState<"pending" | "saving" | null>(null);
  const [editedEnglish, setEditedEnglish] = useState(sentence.english);
  const [isUpdating, setIsUpdating] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);

  const playLabel = t(phase === "failed" ? "practice.demo.retry"
    : isCurrentlyPlaying ? "practice.sentence.stopPlaying" : "practice.sentence.playSentence");
  const PlayIcon = phase === "failed" ? RotateCcw : isCurrentlyPlaying ? Square : Volume2;

  const handleEdit = () => {
    setEditedEnglish(sentence.english);
    onEditingChange?.(true);
  };

  const handleCancelEdit = () => {
    setEditedEnglish(sentence.english);
    onEditingChange?.(false);
  };

  const handleSaveEdit = async () => {
    if (!editedEnglish.trim() || editedEnglish === sentence.english) {
      handleCancelEdit();
      return;
    }

    setIsUpdating(true);
    const result = await onEdit(sentence.id!, editedEnglish.trim());
    setIsUpdating(false);

    if (result.success) {
      onEditingChange?.(false);
    }
  };

  const commitDeletion = useEffectEvent(async () => {
    if (!sentence.id) return;
    setDeletion("saving");
    const result = await onDelete(sentence.id);
    if (!result.success) setDeletion(null);
  });

  // The row owns the grace period. Leaving this version cancels the timer.
  useEffect(() => {
    if (deletion !== "pending") return;
    const timer = window.setTimeout(() => void commitDeletion(), 5000);
    return () => window.clearTimeout(timer);
  }, [deletion]);

  if (deletion) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-border-hairline bg-base-100 px-4 py-2">
        <span role="status" className="text-sm">{t(deletion === "pending" ? "practice.sentence.pendingDelete" : "practice.sentence.deleting")}</span>
        {deletion === "pending" && (
          <button type="button" className="btn btn-ghost min-h-11 text-primary" onClick={() => setDeletion(null)}>
            {t("practice.sentence.undo")}
          </button>
        )}
      </div>
    );
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      handleCancelEdit();
    } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      handleSaveEdit();
    }
  };

  return (
    <div
      className={`group rounded-xl border border-border-hairline bg-base-100 shadow-soft transition-shadow duration-150 hover:shadow-md ${
        isCurrentlyPlaying
          ? "ring-2 ring-primary/45"
          : ""
      }`}
    >
      {/* Center controls on the first 2rem line, even when the sentence wraps. */}
      <div className="grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-start gap-x-2 gap-y-3 p-4">
        {/* Drag handle - only this element triggers drag */}
        <div
          className="grid size-11 -my-1.5 -ml-3 -mr-2 place-items-center cursor-grab active:cursor-grabbing text-muted-foreground/50 hover:text-foreground touch-none select-none transition-colors"
          role="button"
          tabIndex={isEditing ? -1 : 0}
          aria-label={t("practice.sentence.drag")}
          aria-keyshortcuts="ArrowUp ArrowDown"
          title={t("practice.sentence.drag")}
          onKeyDown={event => {
            if (isEditing || event.repeat || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
            event.preventDefault();
            onMove?.(event.key === "ArrowUp" ? -1 : 1);
          }}
          onPointerDown={(e) => {
            e.preventDefault();
            dragControls?.start(e);
          }}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-6 w-6 md:h-5 md:w-5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 8h16M4 16h16"
            />
          </svg>
        </div>

        {/* Speak button */}
        <button
          type="button"
          onClick={onPlay}
          aria-busy={phase === "loading" || phase === "generating"}
          className="btn btn-circle size-11 -my-1.5 btn-ghost text-primary"
          title={playLabel}
          aria-label={playLabel}
        >
          <PlayIcon size={20} aria-hidden />
        </button>

        <div className={isEditing ? "col-span-2 min-w-0" : "min-w-0"}>
          {isEditing ? (
            <div className="space-y-2">
              <textarea
                value={editedEnglish}
                onChange={(e) => setEditedEnglish(e.target.value)}
                onKeyDown={handleKeyDown}
                aria-label={t("practice.sentence.edit")}
                className="textarea min-h-24 w-full text-base [field-sizing:content]"
                rows={2}
                autoFocus
                disabled={isUpdating}
              />
              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className="btn btn-ghost btn-sm min-h-11 active:scale-[0.98]"
                  disabled={isUpdating}
                >
                  <T k="practice.sentence.cancel" />
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="btn btn-primary btn-sm min-h-11 active:scale-[0.98]"
                  disabled={isUpdating || !editedEnglish.trim()}
                >
                  {isUpdating ? (
                    <>
                      <span className="loading loading-spinner loading-xs"></span>
                      <T k="practice.sentence.updating" />
                    </>
                  ) : (
                    <T k="practice.sentence.save" />
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="text-lg font-medium text-base-content leading-8">
              <ClickableWords
                text={sentence.english}
                getWordDefinition={getWordDefinition}
              />
            </div>
          )}
          <PlaybackStatus phase={phase} />
        </div>

        {/* Action buttons */}
        {!isEditing && (
          // Touch screens cannot hover, so the button stays visible there.
          <div className="-my-1.5 transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:has-[:focus-visible]:opacity-100 pointer-fine:has-[[aria-expanded=true]]:opacity-100">
            <SpeechMenu label={t("practice.sentence.more")} triggerRef={menuTrigger}>
              {(close) => {
                const run = (action: () => void) => () => { close(); action(); };
                return (
                  <>
                    {onPlayFrom && (
                      <SpeechMenuItem icon={CirclePlay} label={t("practice.sentence.playFrom")} onClick={run(onPlayFrom)} />
                    )}
                    {onRegenerate && (
                      <SpeechMenuItem icon={RefreshCw} label={t("practice.sentence.regenerate")}
                        disabled={phase === "loading" || phase === "generating"} onClick={run(onRegenerate)} />
                    )}
                    {onInsertAfter && (
                      <SpeechMenuItem icon={ListPlus} label={t("practice.sentence.insertAfter")}
                        disabled={isProcessing || !sentence.id} onClick={run(onInsertAfter)} />
                    )}
                    <SpeechMenuItem icon={Copy} label={t("practice.sentence.copy")} onClick={run(onCopy)} />
                    <SpeechMenuItem icon={Pencil} label={t("practice.sentence.edit")}
                      disabled={isProcessing || editLocked} onClick={run(handleEdit)} />
                    <div className="my-1 border-t border-border-hairline" />
                    <SpeechMenuItem icon={Trash2} label={t("practice.sentence.delete")} danger
                      disabled={isProcessing} onClick={run(() => setDeletion("pending"))} />
                  </>
                );
              }}
            </SpeechMenu>
          </div>
        )}

        {/* Chinese translation */}
        {showChinese && !isEditing && (
          <p className="col-start-3 col-end-5 -ml-3 text-base [overflow-wrap:anywhere] text-muted-foreground border-l-2 border-primary/40 pl-3">
            {sentence.chinese}
          </p>
        )}
      </div>
    </div>
  );
};
