import { useEffect, useRef, useState } from "react";
import { MoreHorizontal, RotateCcw, Square, Volume2 } from "lucide-react";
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
  onEditingChange?: (isEditing: boolean) => void;
  dragControls?: DragControls;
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
  onEditingChange,
  dragControls,
}: SentenceCardProps) => {
  const { t } = useLanguage();
  const [isEditing, setIsEditing] = useState(false);
  const [editedEnglish, setEditedEnglish] = useState(sentence.english);
  const [isUpdating, setIsUpdating] = useState(false);
  // Touch screens have no hover, so the actions sit behind one button there.
  const [actionsOpen, setActionsOpen] = useState(false);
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
    setIsEditing(true);
    setEditedEnglish(sentence.english);
    onEditingChange?.(true);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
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
      setIsEditing(false);
      onEditingChange?.(false);
    }
  };

  const handleDelete = async () => {
    if (!sentence.id) return;
    setActionsOpen(false);
    await onDelete(sentence.id);
  };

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
      className={`group surface-card rounded-xl transition-all duration-200 hover:shadow-elevated ${
        isCurrentlyPlaying
          ? "ring-2 ring-primary ring-offset-2 ring-offset-base-100"
          : ""
      }`}
    >
      {/* Center controls on the first 2rem line, even when the sentence wraps. */}
      <div className="grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-start gap-x-2 gap-y-3 p-4">
        {/* Drag handle - only this element triggers drag */}
        <div
          className="grid size-11 -my-1.5 -ml-3 -mr-2 place-items-center cursor-grab active:cursor-grabbing text-muted-foreground/60 hover:text-foreground touch-none select-none transition-colors"
          title={t("practice.sentence.drag")}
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
                className="textarea w-full text-base focus:border-transparent focus:shadow-none focus:outline-primary focus:-outline-offset-2"
                rows={2}
                autoFocus
                disabled={isUpdating}
              />
              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className="btn btn-ghost btn-sm active:scale-[0.98]"
                  disabled={isUpdating}
                >
                  <T k="practice.sentence.cancel" />
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="btn btn-primary btn-sm active:scale-[0.98]"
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
              aria-expanded={actionsOpen}
              onClick={() => setActionsOpen((open) => !open)}
              className="btn btn-circle btn-ghost size-11 text-base-content/60 pointer-fine:hidden"
              title={t("practice.sentence.more")}
              aria-label={t("practice.sentence.more")}
            >
              <MoreHorizontal className="h-5 w-5" />
            </button>
            <div
              role="group"
              aria-label={t("practice.sentence.more")}
              className={`flex items-center gap-1 transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-within:opacity-100 pointer-coarse:absolute pointer-coarse:right-full pointer-coarse:top-0 pointer-coarse:z-20 pointer-coarse:mr-1 pointer-coarse:rounded-xl pointer-coarse:border pointer-coarse:border-border-hairline pointer-coarse:bg-base-100 pointer-coarse:p-1 pointer-coarse:shadow-floating ${
                actionsOpen ? "" : "pointer-coarse:hidden"
              }`}
            >
              <CopySentenceButton text={sentence.english} />
              <button
                type="button"
                onClick={handleEdit}
                disabled={isProcessing}
                className="btn btn-circle btn-sm btn-ghost pointer-coarse:size-11 text-base-content/60 hover:text-primary"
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
                onClick={handleDelete}
                disabled={isProcessing}
                className="btn btn-circle btn-sm btn-ghost pointer-coarse:size-11 text-base-content/60 hover:text-error"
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
        {!isEditing && (
          <p className="col-start-3 col-end-5 -ml-3 text-base text-muted-foreground border-l-2 border-primary/40 pl-3">
            {sentence.chinese}
          </p>
        )}
      </div>
    </div>
  );
};
