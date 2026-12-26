import { useEffect, useState } from "react";
import { loadDictionary, quickMeaning } from "../../utils/quickDictionary";
import { isSingleWord } from "../../utils/vocabularySearch";
import { SpeakButton } from "../common/SpeakButton";
import { useLanguage } from "../../hooks/useLanguage";

// Preview the local entry without committing the input or starting a model.
export function BookHint({ text, large = false }: { text: string; large?: boolean }) {
  const { t } = useLanguage();
  const [chinese, setChinese] = useState(false);
  const [english, setEnglish] = useState(() => quickMeaning(text, false));
  const [translation, setTranslation] = useState(() => quickMeaning(text, true));
  useEffect(() => {
    if (!isSingleWord(text)) return;
    let active = true;
    void loadDictionary(false).then(() => {
      if (active) setEnglish(quickMeaning(text, false));
    });
    void loadDictionary(true).then(() => {
      if (active) setTranslation(quickMeaning(text, true));
    });
    return () => { active = false; };
  }, [text]);
  if (!isSingleWord(text)) return null;
  const entry = chinese ? translation : english;
  if (!english && !translation) return null;
  return (
    <div className={large ? "mb-4" : "mb-3 rounded-xl border border-accent/15 bg-accent-tint px-3 pb-3 pt-1"}>
      {large && <p className="mb-2 text-xs font-medium text-muted-foreground">{t("reader.vocab.offline")}</p>}
      <div className="flex min-h-11 items-center justify-between gap-2">
        <strong className={`min-w-0 [overflow-wrap:anywhere] ${large ? "text-3xl tracking-tight" : ""}`}>{entry?.base ?? text}</strong>
        <SpeakButton text={text} className="mr-auto" replayOnClick />
        {translation && (!chinese || english) && (
          <button type="button" className="min-h-11 shrink-0 px-1 text-sm font-medium text-accent"
            onClick={() => setChinese(value => !value)}>
            {t(chinese ? "reader.selection.showEnglish" : "reader.vocab.reveal")}
          </button>
        )}
      </div>
      {entry && <p lang={chinese ? "zh-TW" : "en"} className={large ? "mt-4 text-lg leading-relaxed" : "text-sm leading-relaxed"}>{entry.meaning}</p>}
    </div>
  );
}
