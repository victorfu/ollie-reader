import { useState } from "react";
import { ChevronDown, Volume2 } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";
import type { VocabularyWord } from "../../types/vocabulary";

/** Common words have dozens of meanings; the first few are the usual ones. */
const FIRST_MEANINGS = 3;

interface DefinitionListProps {
  word: Pick<VocabularyWord, "definitions" | "examples">;
  showChinese: boolean;
  onSpeak?: (text: string) => void;
}

/** A word's meanings, most common first, each with its own example sentence. */
export function DefinitionList({ word, showChinese, onSpeak }: DefinitionListProps) {
  const { t } = useLanguage();
  const [showAll, setShowAll] = useState(false);
  const { definitions, examples } = word;
  // Newer entries have one example per meaning, in the same order. Older ones
  // do not, so their examples are listed after the meanings instead.
  const paired = examples.length === definitions.length;
  const total = Math.max(definitions.length, examples.length);
  const limit = showAll ? total : FIRST_MEANINGS;

  const example = (index: number) => {
    const item = examples[index];
    return (
      <div key={index} className="mt-1 flex items-start gap-1 border-l-2 border-base-content/10 pl-2">
        <div className="min-w-0 flex-1 text-sm">
          <p lang="en" className="italic text-base-content/70">{item.sentence}</p>
          {showChinese && item.translation && (
            <p className="text-xs text-base-content/60">{item.translation}</p>
          )}
        </div>
        {onSpeak && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onSpeak(item.sentence);
            }}
            className="btn btn-ghost btn-circle size-11 min-h-0 shrink-0 text-base-content/60 lg:size-8"
            aria-label={t("reader.speakExample")}
          >
            <Volume2 className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  };

  return (
    <div>
      <ol className="space-y-3">
        {definitions.slice(0, limit).map((def, index) => {
          const chinese = showChinese ? def.definitionChinese : "";
          const english = def.definition || (chinese ? "" : def.definitionChinese);
          return (
            <li key={index}>
              {def.partOfSpeech && (
                <span className="text-xs font-medium text-accent">{def.partOfSpeech}</span>
              )}
              {chinese && (
                <p className="text-base font-medium leading-snug text-base-content">{chinese}</p>
              )}
              {english && (
                <p className={chinese ? "text-sm text-base-content/70" : "text-base leading-snug text-base-content"}>
                  {english}
                </p>
              )}
              {paired && example(index)}
            </li>
          );
        })}
      </ol>
      {!paired && examples.length > 0 && (
        <div className="mt-3 space-y-1">
          {examples.slice(0, limit).map((_, index) => example(index))}
        </div>
      )}
      {total > FIRST_MEANINGS && (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={(event) => {
            event.stopPropagation();
            setShowAll(!showAll);
          }}
          className="mt-2 flex min-h-11 w-full items-center justify-center gap-1 rounded-lg text-sm font-medium text-accent transition-colors hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent lg:min-h-9"
        >
          {showAll
            ? t("reader.meanings.less")
            : t("reader.meanings.more", { count: total - FIRST_MEANINGS })}
          <ChevronDown className={`size-4 ${showAll ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
