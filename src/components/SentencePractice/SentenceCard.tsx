import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CirclePlay, ListPlus, MoreHorizontal, RotateCcw, Square, Volume2 } from "lucide-react";
import type { DragControls } from "framer-motion";
import { PlaybackStatus, type PlaybackPhase } from "./PlaybackStatus";
import { useLanguage } from "../../hooks/useLanguage";
import { T } from "../common/T";
import { CopySentenceButton } from "./CopySentenceButton";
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
  // Keep sentence text readable on narrow windows as well as touch screens.
  const [actionsOpen, setActionsOpen] = useState<false | "above" | "below">(false);
  const actionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!actionsOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (!actionsRef.current?.contains(event.target as Node)) setActionsOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [actionsOpen]);

  const playLabel = t(phase === "failed" ? "practice.demo.retry"
    : isCurrentlyPlaying ? "practice.sentence.stopPlaying" : "practice.sentence.playSentence");
  const PlayIcon = phase === "failed" ? RotateCcw : isCurrentlyPlaying ? Square : Volume2;

  const handleEdit = () => {
    setActionsOpen(false);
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
          <div
            ref={actionsRef}
            className="relative -my-1.5 flex min-h-11 items-center"
            onKeyDown={(event) => {
              if (event.key === "Escape") setActionsOpen(false);
            }}
          >
            <button
              type="button"
              aria-expanded={!!actionsOpen}
              onClick={event => {
                const rect = event.currentTarget.getBoundingClientRect();
                const above = window.innerHeight - rect.top < 164 && rect.bottom > 164;
                setActionsOpen(actionsOpen ? false : above ? "above" : "below");
              }}
              className="btn btn-circle btn-ghost size-11 text-base-content/60 sm:pointer-fine:hidden"
              title={t("practice.sentence.more")}
              aria-label={t("practice.sentence.more")}
            >
              <MoreHorizontal className="h-5 w-5" />
            </button>
            <div
              role="group"
              aria-label={t("practice.sentence.more")}
              className={`flex items-center gap-1 transition-opacity sm:pointer-fine:opacity-0 sm:pointer-fine:group-hover:opacity-100 sm:pointer-fine:focus-within:opacity-100 sentence-menu:absolute sentence-menu:right-full sentence-menu:z-20 sentence-menu:w-44 sentence-menu:flex-wrap sentence-menu:justify-center sentence-menu:mr-1 sentence-menu:rounded-xl sentence-menu:border sentence-menu:border-border-hairline sentence-menu:bg-base-100 sentence-menu:p-1 sentence-menu:shadow-floating ${
                actionsOpen === "above" ? "sentence-menu:bottom-0" : actionsOpen ? "sentence-menu:top-0" : "sentence-menu:hidden"
              }`}
            >
              {onPlayFrom && (
                <button type="button"
                  className="btn btn-circle btn-sm btn-ghost text-primary sentence-menu:h-11 sentence-menu:w-full sentence-menu:justify-start sentence-menu:rounded-lg sentence-menu:px-3"
                  aria-label={t("practice.sentence.playFrom")} title={t("practice.sentence.playFrom")}
                  onClick={() => { setActionsOpen(false); onPlayFrom(); }}>
                  <CirclePlay size={18} aria-hidden />
                  <span className="hidden sentence-menu:inline">{t("practice.sentence.playFrom")}</span>
                </button>
              )}
              {onInsertAfter && (
                <button type="button" aria-haspopup="dialog" disabled={isProcessing || !sentence.id}
                  className="btn btn-circle btn-sm btn-ghost text-base-content/75 hover:text-primary sentence-menu:h-11 sentence-menu:w-full sentence-menu:justify-start sentence-menu:rounded-lg sentence-menu:px-3"
                  aria-label={t("practice.sentence.insertAfter")} title={t("practice.sentence.insertAfter")}
                  onClick={() => { setActionsOpen(false); onInsertAfter(); }}>
                  <ListPlus size={18} aria-hidden />
                  <span className="hidden sentence-menu:inline">{t("practice.sentence.insertAfter")}</span>
                </button>
              )}
              <CopySentenceButton text={sentence.english} />
              <button
                type="button"
                onClick={handleEdit}
                disabled={isProcessing || editLocked}
                className="btn btn-circle btn-sm btn-ghost sentence-menu:size-11 text-base-content/60 hover:text-primary"
                title={t("practice.sentence.edit")}
                aria-label={t("practice.sentence.edit")}
              >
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
                    strokeWidth={2}
                    d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                  />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActionsOpen(false);
                  setDeletion("pending");
                }}
                disabled={isProcessing}
                className="btn btn-circle btn-sm btn-ghost sentence-menu:size-11 text-base-content/60 hover:text-error"
                title={t("practice.sentence.delete")}
                aria-label={t("practice.sentence.delete")}
              >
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
                    strokeWidth={2}
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
              </button>
            </div>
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
