import { useState } from "react";
import { Check, Plus, Languages, BookOpen } from "lucide-react";
import type { SentenceTranslation } from "../../types/sentenceTranslation";
import { SpeakButton } from "../common/SpeakButton";
import { T } from "../common/T";
import { useLanguage } from "../../hooks/useLanguage";

export interface SentenceDetailPanelProps {
  sentence: SentenceTranslation;
  onAddKeyWord: (
    word: string,
  ) => Promise<{ success: boolean; existed?: boolean; message?: string }>;
}

/** Detail view for a translated sentence: full text, translation, key words. */
export const SentenceDetailPanel = ({
  sentence,
  onAddKeyWord,
}: SentenceDetailPanelProps) => {
  const { t, language } = useLanguage();
  // Serialize keyword additions to avoid overlapping requests.
  const [pendingWord, setPendingWord] = useState<string | null>(null);
  const [addedWords, setAddedWords] = useState<Set<string>>(new Set());

  const handleAddKeyWord = async (word: string) => {
    if (pendingWord) return;
    setPendingWord(word);
    try {
      const result = await onAddKeyWord(word);
      if (result.success) {
        setAddedWords((prev) => new Set(prev).add(word.toLowerCase()));
      }
    } finally {
      setPendingWord(null);
    }
  };

  const keyWords = sentence.keyWords ?? [];

  return (
    <div className="h-full">
      {/* Header — mirrors WordDetailPanel: speak button hugs the text */}
      <div className="flex items-start gap-3 mb-6">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-2">
            <h2 className="min-w-0 flex-1 text-2xl font-semibold leading-snug tracking-tight [overflow-wrap:anywhere] sm:text-3xl">
              {sentence.english}
            </h2>
            <SpeakButton text={sentence.english} label={t("reader.sentence.speak")} size="md" replayOnClick />
          </div>
        </div>
      </div>

      {/* Translation */}
      <div className="mb-6">
        <h3 className="mb-2 flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Languages className="size-4 text-accent" /> <T k="reader.sentence.translation" />
        </h3>
        <p className="rounded-xl bg-accent-tint p-4 text-lg leading-relaxed [overflow-wrap:anywhere]">
          {sentence.chinese}
        </p>
      </div>

      {/* Key words */}
      {keyWords.length > 0 && (
        <div className="mb-6">
          <h3 className="mb-1 flex items-center gap-2 font-semibold">
            <BookOpen className="size-4 text-accent" /> <T k="reader.sentence.keyWords" />
          </h3>
          <p className="mb-3 text-xs text-muted-foreground">
            <T k="reader.sentence.keyWordsHint" />
          </p>
          <div className="flex flex-wrap gap-2">
            {keyWords.map((keyWord) => {
              const added = addedWords.has(keyWord.word.toLowerCase());
              const isPending = pendingWord === keyWord.word;
              return (
                <button
                  key={keyWord.word}
                  type="button"
                  disabled={added || pendingWord !== null}
                  onClick={() => handleAddKeyWord(keyWord.word)}
                  className={`inline-flex min-h-11 max-w-full flex-wrap items-center gap-1.5 rounded-lg [overflow-wrap:anywhere] border px-3 py-1.5 text-sm shadow-soft transition-all active:scale-[0.98] ${
                    added
                      ? "border-success/40 bg-success/10 text-success"
                      : "border-border-hairline bg-background/70 hover:border-accent/50 hover:bg-accent-tint disabled:opacity-60"
                  }`}
                  title={
                    added
                      ? t("reader.sentence.inWordBook")
                      : t("reader.sentence.addKeyWord", { word: keyWord.word })
                  }
                >
                  {isPending ? (
                    <span className="loading loading-spinner loading-xs" />
                  ) : added ? (
                    <Check className="size-3.5" strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                  )}
                  <span className="font-semibold">{keyWord.word}</span>
                  <span
                    className={added ? "text-success/80" : "text-muted-foreground"}
                  >
                    {keyWord.meaning}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <p className="flex flex-wrap items-center gap-2 border-t border-border-hairline pt-4 text-xs text-muted-foreground">
        <T k="reader.addedAt" />
        <time>{new Date(sentence.createdAt).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" })}</time>
      </p>
    </div>
  );
};
