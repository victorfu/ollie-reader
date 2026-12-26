import { useState } from "react";
import { ChevronDown, Languages } from "lucide-react";
import type { Example, VocabularyWord } from "../../types/vocabulary";
import { useLanguage } from "../../hooks/useLanguage";
import { useSettings } from "../../hooks/useSettings";
import { splitWordForms } from "../../utils/wordForms";
import { SpeakButton } from "../common/SpeakButton";

export function InContext({ text, word }: { text: string; word: string }) {
  return <>{splitWordForms(text, word).map((part, i) => part.match
    ? <strong key={i} className="font-semibold text-accent">{part.text}</strong>
    : part.text)}</>;
}

function ExampleLine({ example, word, translated }: {
  example: Example; word: string; translated: boolean;
}) {
  const { t } = useLanguage();
  return (
    <div className="mt-2 flex items-center gap-2 rounded-lg bg-base-200/60 px-3 py-1.5">
      <div className="min-w-0 flex-1 text-base leading-relaxed [overflow-wrap:anywhere]">
        <p lang="en"><InContext text={example.sentence} word={word} /></p>
        {translated && example.translation && (
          <p lang="zh-TW" className="mt-1 text-sm text-muted-foreground">{example.translation}</p>
        )}
      </div>
      <SpeakButton text={example.sentence} label={t("reader.speakExample")} replayOnClick />
    </div>
  );
}

const INITIAL_COUNT = 5;

export function WordMeanings({ word }: { word: VocabularyWord }) {
  const { t } = useLanguage();
  const { showChineseTranslation, updateShowChineseTranslation } = useSettings();
  const [hint, setHint] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const { definitions, examples } = word;
  const paired = examples.length === definitions.length;
  const remaining = Math.max(definitions.length, examples.length) - INITIAL_COUNT;
  const limit = expanded ? undefined : INITIAL_COUNT;

  return (
    <section className="mb-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-hairline">
        <h3 className="text-sm font-semibold">
          {t(definitions.length ? "reader.vocab.definitions" : "reader.vocab.examples")}
          <span className="ml-2 font-normal tabular-nums text-muted-foreground">{definitions.length || examples.length}</span>
        </h3>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-muted-foreground">
          {t("reader.vocab.showChinese")}
          <input type="checkbox" className="toggle toggle-sm toggle-accent"
            checked={showChineseTranslation}
            onChange={event => {
              setHint(null);
              updateShowChineseTranslation(event.target.checked);
            }} />
        </label>
      </div>
      <ol className="divide-y divide-border-hairline">
        {definitions.slice(0, limit).map((def, index) => {
          const translated = showChineseTranslation || hint === index;
          const example = paired ? examples[index] : undefined;
          return (
            <li key={index} className="py-3">
              <div className="flex min-h-9 items-center gap-2">
                <span className="text-xs tabular-nums text-muted-foreground">{String(index + 1).padStart(2, "0")}</span>
                <span className="mr-auto rounded-md bg-accent-tint px-2 py-0.5 text-sm font-medium text-accent">
                  {def.partOfSpeech}
                </span>
                {!showChineseTranslation && def.definition && (def.definitionChinese || example?.translation) && (
                  <button type="button" aria-expanded={translated}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-medium text-accent hover:bg-accent-tint lg:min-h-8"
                    onClick={() => setHint(translated ? null : index)}>
                    <Languages className="size-4" />
                    {t(translated ? "reader.vocab.conceal" : "reader.vocab.reveal")}
                  </button>
                )}
                {def.definition && <SpeakButton text={def.definition} label={t("reader.vocab.speakDefinition")} replayOnClick />}
              </div>
              <p className="mt-1 text-lg font-medium leading-relaxed [overflow-wrap:anywhere]">
                {def.definition || def.definitionChinese}
              </p>
              {translated && def.definition && def.definitionChinese && (
                <p lang="zh-TW" className="mt-1 text-base text-muted-foreground">{def.definitionChinese}</p>
              )}
              {example && <ExampleLine example={example} word={word.word} translated={translated} />}
            </li>
          );
        })}
      </ol>
      {/* Legacy entries have no reliable one-to-one mapping. */}
      {!paired && examples.length > 0 && (
        <div className="mt-3">
          {definitions.length > 0 && <h3 className="text-sm font-semibold">{t("reader.vocab.examples")}</h3>}
          {examples.slice(0, limit).map((example, index) =>
            <ExampleLine key={index} example={example} word={word.word} translated={showChineseTranslation} />)}
        </div>
      )}
      {remaining > 0 && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}
          className="btn btn-ghost mt-2 min-h-11 w-full text-accent">
          {expanded ? t("reader.meanings.less") : t("reader.meanings.more", { count: remaining })}
          <ChevronDown className={expanded ? "size-4 rotate-180" : "size-4"} />
        </button>
      )}
    </section>
  );
}
