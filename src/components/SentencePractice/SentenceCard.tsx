import { useEffect, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import type { DragControls } from "framer-motion";
import { useSpeechState } from "../../hooks/useSpeechState";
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
  onEditingChange,
  dragControls,
}: SentenceCardProps) => {
  const { speak, isLoadingAudio, speakingText } = useSpeechState();
  const isLoadingSentence = isLoadingAudio && speakingText === sentence.english;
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

  const handleSpeak = () => {
    if (isLoadingSentence) return;
    speak(sentence.english);
  };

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
      <div className="p-4">
        {/* English sentence */}
        <div className="flex flex-wrap sm:flex-nowrap items-start gap-2">
          {/* Drag handle - only this element triggers drag */}
          <div
            className="shrink-0 mt-0.5 cursor-grab active:cursor-grabbing text-muted-foreground/60 hover:text-foreground touch-none select-none transition-colors"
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
            onClick={handleSpeak}
            aria-busy={isLoadingSentence}
            className="btn btn-circle btn-sm btn-ghost text-primary shrink-0 mt-0.5"
            title={t("practice.sentence.playSentence")}
            aria-label={t("practice.sentence.playSentence")}
          >
            {isLoadingSentence ? (
              <span className="loading loading-spinner loading-xs"></span>
            ) : (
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
                  d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"
                />
              </svg>
            )}
          </button>

          <div className="flex-1 min-w-0">
            {isEditing ? (
              <div className="space-y-2">
                <textarea
                  value={editedEnglish}
                  onChange={(e) => setEditedEnglish(e.target.value)}
                  onKeyDown={handleKeyDown}
                  className="textarea textarea-bordered w-full text-base"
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
              <div className="text-lg font-medium text-base-content leading-relaxed">
                <ClickableWords
                  text={sentence.english}
                  getWordDefinition={getWordDefinition}
                />
              </div>
            )}
          </div>

          {/* Action buttons */}
          {!isEditing && (
            <div
              ref={actionsRef}
              className="relative ml-auto flex shrink-0 items-center"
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
        </div>

        {/* Chinese translation */}
        {!isEditing && (
          <p className="text-base text-muted-foreground mt-2 ml-16 border-l-2 border-primary/40 pl-3">
            {sentence.chinese}
          </p>
        )}
      </div>
    </div>
  );
};
