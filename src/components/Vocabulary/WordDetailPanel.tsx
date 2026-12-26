import { Link, useInRouterContext } from "react-router-dom";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { InContext, WordMeanings } from "./WordMeanings";
import { FileText, Tags, ArrowUpRight } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";
import { T } from "../common/T";
import { Toast } from "../common/Toast";
import { RefreshIcon } from "../icons";
import { SpeakButton } from "../common/SpeakButton";
import { CefrBadge } from "../common/CefrBadge";
import type { VocabularyWord } from "../../types/vocabulary";
import type { CefrInfo } from "../../types/wordPractice";

export interface WordDetailPanelProps {
  word: VocabularyWord;
  onUpdateWord: (
    wordId: string,
    updates: Partial<VocabularyWord>,
  ) => Promise<{ success: boolean; message?: string }>;
  onRegenerateWordDetails: (
    wordId: string,
    word: string,
    signal?: AbortSignal,
  ) => Promise<{
    success: boolean;
    message?: string;
    updatedWord?: Partial<VocabularyWord>;
  }>;
  availableTags?: string[];
  /** Called when the tag editor opens, so suggestions can load lazily. */
  onTagEditorOpen?: () => void;
  /** CEFR level of the word; no badge when null or omitted. */
  cefr?: CefrInfo | null;
  /** Optional trailing header control, kept in flow to avoid title overlap. */
  headerAction?: ReactNode;
}

export const WordDetailPanel = ({
  word: initialWord,
  onUpdateWord,
  onRegenerateWordDetails,
  availableTags = [],
  onTagEditorOpen,
  cefr,
  headerAction,
}: WordDetailPanelProps) => {
  const { t, language } = useLanguage();
  const inRouter = useInRouterContext();
  const [word, setWord] = useState<VocabularyWord>(initialWord);
  const [isEditing, setIsEditing] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [toast, setToast] = useState<{
    message: ReactNode;
    type: "success" | "error" | "info";
  } | null>(null);
  const [editedTags, setEditedTags] = useState<string[]>([...word.tags]);
  const [editedDifficulty, setEditedDifficulty] = useState(
    word.difficulty || "",
  );
  const [newTag, setNewTag] = useState("");
  const [revision, setRevision] = useState(0);
  const regenerateControllerRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      regenerateControllerRef.current?.abort();
    },
    [],
  );

  const handleSave = async () => {
    const updates = {
      tags: editedTags,
      difficulty: editedDifficulty as "easy" | "medium" | "hard" | undefined,
    };
    const result = await onUpdateWord(word.id!, updates);
    if (!result.success) {
      setToast({
        message: result.message || (
          <T k="reader.vocab.saveFailed" />
        ),
        type: "error",
      });
      return;
    }
    setWord((prev) => ({ ...prev, ...updates }));
    setIsEditing(false);
    setToast({
      message: <T k="reader.vocab.tagsSaved" />,
      type: "success",
    });
  };

  const handleAddTag = (tag?: string) => {
    const trimmedTag = (tag ?? newTag).trim();
    if (!trimmedTag) return;
    if (!editedTags.includes(trimmedTag)) {
      setEditedTags((prev) => [...prev, trimmedTag]);
    }
    setNewTag("");
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setEditedTags((prev) => prev.filter((t) => t !== tagToRemove));
  };

  const tagSuggestions = useMemo(() => {
    return availableTags.filter(
      (tag) =>
        !editedTags.includes(tag) &&
        (newTag.trim() === "" || tag.toLowerCase().includes(newTag.toLowerCase())),
    );
  }, [availableTags, editedTags, newTag]);

  const handleRegenerate = async () => {
    if (!word.id || isRegenerating) return;
    regenerateControllerRef.current?.abort();
    const controller = new AbortController();
    regenerateControllerRef.current = controller;
    setIsRegenerating(true);
    setToast(null);
    try {
      const result = await onRegenerateWordDetails(
        word.id,
        word.word,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.success && result.updatedWord) {
        setWord((prev) => ({ ...prev, ...result.updatedWord }));
        setRevision(value => value + 1);
        setToast({
          message: <T k="reader.vocab.regenerated" />,
          type: "success",
        });
      } else {
        setToast({
          message: result.message || (
            <T k="reader.vocab.regenerateFailed" />
          ),
          type: "error",
        });
      }
    } catch {
      setToast({
        message: <T k="reader.vocab.regenerateError" />,
        type: "error",
      });
    } finally {
      if (regenerateControllerRef.current === controller) {
        regenerateControllerRef.current = null;
      }
      if (!controller.signal.aborted) {
        setIsRegenerating(false);
      }
    }
  };

  return (
    <div className="h-full">
      {/* Header */}
      <div className="mb-3 flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight [overflow-wrap:anywhere]">
              {word.word}
            </h2>
            {cefr && <CefrBadge info={cefr} />}
            <SpeakButton text={word.word} label={t("reader.vocab.pronounce")} size="md" replayOnClick />
          </div>
        </div>
        {headerAction}
      </div>

      <WordMeanings key={revision} word={word} />

      {word.sourcePdfName && (
        <section className="mb-5 rounded-xl border border-border-hairline bg-base-200/40 px-4 py-3 text-sm">
          <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold text-muted-foreground"><FileText className="size-4" />{t("reader.vocab.source")}</h3>
          {word.sourceContext && word.sourceContext !== word.word && (
            <blockquote lang="en" className="mb-1 text-base leading-relaxed"><InContext text={word.sourceContext} word={word.word} /></blockquote>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <span className="break-all text-muted-foreground">
              {word.sourcePdfName}{word.sourcePage && ` · p. ${word.sourcePage}`}
            </span>
            {inRouter && word.sourcePage && (
              <Link className="inline-flex min-h-11 items-center font-medium text-accent hover:underline"
                to="/reader" state={{ pdfSource: {
                  filename: word.sourcePdfName, page: word.sourcePage,
                  sentence: word.sourceContext ?? "", uid: word.userId,
                } }}>
                <T k="reader.source.return" /><ArrowUpRight className="ml-1 size-4" />
              </Link>
            )}
          </div>
        </section>
      )}

      {/* Tags and Difficulty */}
      <div className="mb-6">
        {isEditing ? (
          <div className="space-y-3">
            <div>
              <label className="label">
                <span className="label-text">
                  <T k="reader.vocab.tags" />
                </span>
              </label>
              {editedTags.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2">
                  {editedTags.map((tag) => (
                    <span key={tag} className="badge badge-primary gap-1">
                      {tag}
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(tag)}
                        className="hover:text-error"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  className="input input-bordered min-h-11 min-w-0 flex-1 text-base"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder={t("reader.vocab.tagPlaceholder")}
                  onKeyDown={(e) => {
                    // Safari may end composition before the confirming keydown.
                    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => handleAddTag()}
                  className="btn btn-sm btn-primary"
                  disabled={!newTag.trim()}
                >
                  <T k="reader.vocab.addTag" />
                </button>
              </div>
              {tagSuggestions.length > 0 && (
                <div className="mt-2">
                  <span className="text-xs text-muted-foreground mb-1 block">
                    <T k="reader.vocab.quickPick" />
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {tagSuggestions.slice(0, 10).map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleAddTag(tag)}
                        className="inline-flex min-h-11 items-center rounded-lg bg-accent-tint px-3 text-sm text-accent cursor-pointer hover:badge-primary transition-colors"
                      >
                        + {tag}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div>
              <label className="label">
                <span className="label-text">
                  <T k="reader.vocab.difficulty" />
                </span>
              </label>
              <select
                className="select select-bordered w-full"
                value={editedDifficulty}
                onChange={(e) => setEditedDifficulty(e.target.value)}
              >
                <option value="">{t("reader.vocab.difficulty.unset")}</option>
                <option value="easy">{t("reader.vocab.difficulty.easy")}</option>
                <option value="medium">{t("reader.vocab.difficulty.medium")}</option>
                <option value="hard">{t("reader.vocab.difficulty.hard")}</option>
              </select>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={handleSave} className="btn btn-primary min-h-11">
                <T k="reader.vocab.save" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsEditing(false);
                  setEditedTags([...word.tags]);
                  setEditedDifficulty(word.difficulty || "");
                }}
                className="btn btn-ghost min-h-11"
              >
                <T k="common.cancel" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 items-center">
            {word.difficulty && (
              <span
                className={`badge ${
                  word.difficulty === "easy"
                    ? "badge-success"
                    : word.difficulty === "medium"
                      ? "badge-warning"
                      : "badge-error"
                }`}
              >
                <T
                  k={
                    word.difficulty === "easy"
                      ? "reader.vocab.difficulty.easy"
                      : word.difficulty === "medium"
                        ? "reader.vocab.difficulty.medium"
                        : "reader.vocab.difficulty.hard"
                  }
                />
              </span>
            )}
            {word.tags.map((tag) => (
              <span key={tag} className="rounded-md bg-base-200 px-2 py-1 text-xs font-medium text-base-content/75 [overflow-wrap:anywhere]">
                {tag}
              </span>
            ))}
            <button
              type="button"
              onClick={() => {
                setIsEditing(true);
                onTagEditorOpen?.();
              }}
              className="btn btn-ghost min-h-11 gap-1 text-sm text-muted-foreground"
            >
              <Tags className="size-4" /><T k="reader.vocab.editTags" />
            </button>
            <button
              type="button"
              onClick={handleRegenerate}
              disabled={isRegenerating}
              className="btn btn-circle btn-ghost ml-auto size-11 shrink-0 text-muted-foreground lg:size-9"
              title={t("reader.vocab.regenerate")}
              aria-label={t("reader.vocab.regenerate")}
            >
              {isRegenerating ? (
                <span className="loading loading-spinner loading-xs" />
              ) : (
                <RefreshIcon />
              )}
            </button>
          </div>
        )}
      </div>

      <p className="flex flex-wrap items-center gap-2 border-t border-border-hairline pt-4 text-xs text-muted-foreground">
        <T k="reader.addedAt" />
        <time>{new Date(word.createdAt).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" })}</time>
      </p>

      {toast && (
        <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
      )}
    </div>
  );
};
