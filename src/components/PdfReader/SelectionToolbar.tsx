import { isSingleWord } from "../../utils/vocabularySearch";
import type { VocabularyWord } from "../../types/vocabulary";
import { loadDictionary, quickMeaning } from "../../utils/quickDictionary";
import { memo, useEffect, useState } from "react";
import { StickyNote, Trash2 } from "lucide-react";
import { MARK_COLORS, type MarkColor } from "../../types/bookMark";
import { MARK_SWATCH } from "./markColors";
import type { SelectionToolbarPosition } from "../../hooks/useTextSelection";
import { useLanguage } from "../../hooks/useLanguage";

interface SelectionToolbarProps {
  selectedText: string;
  showChinese?: boolean;
  saved?: VocabularyWord;
  onSpeak: () => void;
  onTranslate: () => void;
  onClear: () => void;
  onAddToVocabulary?: () => void;
  position?: SelectionToolbarPosition | null;
  /** Left out when marks cannot be saved for this PDF. */
  marks?: {
    /** Colour of the highlight the selection is in, if any. */
    active: MarkColor | null;
    onRecolor: (color: MarkColor) => void;
    onNote: () => void;
    onRemove: () => void;
  };
}

// Keyed by the selection so revealing a hint never changes the next word
// or the language preference shared with the word book.
function WordPreview({ text, saved, showChinese, availableHeight }: {
  text: string;
  saved?: VocabularyWord;
  showChinese: boolean;
  availableHeight?: number;
}) {
  const { t } = useLanguage();
  const [chinese, setChinese] = useState(showChinese);
  const [local, setLocal] = useState(() => ({
    en: quickMeaning(text, false), zh: quickMeaning(text, true),
  }));
  const definition = saved?.definitions[0];
  useEffect(() => {
    let active = true;
    const load = async (zh: boolean) => {
      await loadDictionary(zh);
      if (!active) return;
      const entry = quickMeaning(text, zh);
      if (entry) setLocal(previous => ({ ...previous, [zh ? "zh" : "en"]: entry }));
    };
    if (!definition?.definition) void load(false);
    if (!definition?.definitionChinese) void load(true);
    return () => { active = false; };
  }, [text, definition]);

  const en = definition?.definition || local.en?.meaning;
  const zh = definition?.definitionChinese || local.zh?.meaning;
  const meaning = chinese ? zh : en;
  const alternate = chinese ? en : zh;
  if (!meaning && !alternate) return null;
  const label = t(chinese ? "reader.selection.showEnglish" : "reader.selection.showChinese");
  // Fit whole lines between the selection toolbar and the viewport edge.
  const lines = Math.min(8, Math.max(2, Math.floor(((availableHeight ?? 260) - 100) / 20)));

  return (
    <div className="mx-auto flex w-80 max-w-[calc(100vw-2rem)] items-center gap-2 rounded-xl border border-border-hairline bg-base-100 px-3 py-2 text-sm text-base-content shadow-lg">
      <div key={String(chinese)} role="status" className="min-w-0 flex-1 overflow-y-auto overscroll-contain leading-5 [overflow-wrap:anywhere]"
        style={{ maxHeight: `${lines}lh` }}>
        <strong lang="en">{saved?.word ?? (chinese ? local.zh : local.en)?.base ?? text}</strong>{" "}
        <span lang={chinese ? "zh-TW" : "en"}>{meaning}</span>
      </div>
      {alternate && (
        <button type="button" aria-label={label} title={label}
          className="min-h-11 min-w-11 shrink-0 rounded-lg bg-accent/10 px-2 font-medium text-accent hover:bg-accent/20 focus-visible:ring-2 focus-visible:ring-accent"
          onClick={() => setChinese(value => !value)}>
          {chinese ? "EN" : "中文"}
        </button>
      )}
    </div>
  );
}

export const SelectionToolbar = memo(
  ({
    selectedText,
    showChinese,
    saved: prefetched,
    onSpeak,
    onTranslate,
    onClear,
    onAddToVocabulary,
    position = null,
    marks,
  }: SelectionToolbarProps) => {
  const { t } = useLanguage();
  if (!selectedText) return null;
  const single = isSingleWord(selectedText);
  const text = selectedText.trim();
  const saved = prefetched?.word.toLowerCase() === text.toLowerCase() ? prefetched : undefined;
  const below = position?.placement === "below";
  const tooltip = below ? "tooltip-top" : "tooltip-bottom";

  const isFloating = Boolean(position);
  const translateY = position?.placement === "above" ? "-translate-y-full" : "translate-y-0";
  const containerClasses = isFloating
    ? `fixed z-50 transform -translate-x-1/2 ${translateY}`
    : "fixed bottom-6 left-1/2 transform -translate-x-1/2 z-50";
  const containerStyle = isFloating
    ? { top: position!.top, left: position!.left }
    : undefined;

  return (
    <div
      className={`${containerClasses} flex gap-1 ${below ? "flex-col-reverse" : "flex-col"}`}
      style={containerStyle}
      // Keep the native selection alive until the action's click handler runs.
      onMouseDown={(event) => event.preventDefault()}
    >
      {single && showChinese !== undefined && (
        <WordPreview key={`${text}:${showChinese}`} text={text} saved={saved}
          showChinese={showChinese} availableHeight={position && marks?.active ? (position.availableHeight ?? 260) - 52 : position?.availableHeight} />
      )}
      {marks?.active && (
        <div className="mx-auto flex w-fit items-center rounded-full border border-border-hairline bg-base-100 px-1 shadow-lg">
          {MARK_COLORS.map((color) => (
            <button key={color} type="button" onClick={() => marks.onRecolor(color)}
              aria-label={t(`reader.marks.color.${color}`)} aria-pressed={marks.active === color}
              className="group grid size-9 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:size-11">
              <span className={`size-5 rounded-full ${MARK_SWATCH[color]} ring-offset-2 ring-offset-base-100 group-aria-pressed:ring-2 group-aria-pressed:ring-base-content/60`} />
            </button>
          ))}
          <button type="button" onClick={marks.onRemove} aria-label={t("reader.marks.remove")} title={t("reader.marks.remove")}
            className="grid size-9 place-items-center rounded-full text-error hover:bg-error/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:size-11">
            <Trash2 size={16} aria-hidden />
          </button>
        </div>
      )}
      <div className="mx-auto flex w-fit items-center rounded-full border border-accent/20 bg-accent p-1.5 text-accent-content shadow-floating">
        <div className="flex gap-1.5 pointer-coarse:gap-2">
          {/* Speak button */}
          <button
            type="button"
            onClick={onSpeak}
            className={`btn btn-circle size-8 border-0 pointer-coarse:size-11 bg-accent-content text-accent hover:bg-accent-content/90 tooltip ${tooltip}`}
            data-tip={t("reader.speak")}
            aria-label={t("reader.selection.speakLabel")}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="size-4 pointer-coarse:size-5"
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
          </button>

          {/* Single word: Vocabulary lookup button (查詢/加入生詞本) */}
          {single && onAddToVocabulary && (
            <button
              type="button"
              onClick={onAddToVocabulary}
              className={`btn btn-circle size-8 border-0 pointer-coarse:size-11 bg-accent-content text-accent hover:bg-accent-content/90 tooltip ${tooltip}`}
              data-tip={t("reader.selection.lookup")}
              aria-label={t("reader.selection.lookupLabel")}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="size-4 pointer-coarse:size-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
                />
              </svg>
            </button>
          )}

          {/* Multiple words / sentence: Translate button */}
          {!single && (
            <button
              type="button"
              onClick={onTranslate}
              className={`btn btn-circle size-8 border-0 pointer-coarse:size-11 bg-accent-content text-accent hover:bg-accent-content/90 tooltip ${tooltip}`}
              data-tip={t("reader.selection.translate")}
              aria-label={t("reader.selection.translateLabel")}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="size-4 pointer-coarse:size-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129"
                />
              </svg>
            </button>
          )}

          {marks && (
            <button type="button" onClick={marks.onNote}
              className={`btn btn-circle size-8 border-0 pointer-coarse:size-11 bg-accent-content text-accent hover:bg-accent-content/90 tooltip ${tooltip}`}
              data-tip={t("reader.marks.note")} aria-label={t("reader.marks.note")}>
              <StickyNote className="size-4 pointer-coarse:size-5" aria-hidden />
            </button>
          )}

          {/* Clear button */}
          <button
            type="button"
            onClick={onClear}
            className={`btn btn-circle size-8 border-0 pointer-coarse:size-11 bg-accent-content/20 text-accent-content hover:bg-accent-content/30 tooltip ${tooltip}`}
            data-tip={t("reader.selection.clear")}
            aria-label={t("reader.selection.clearLabel")}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="size-3.5 pointer-coarse:size-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
  }
);

SelectionToolbar.displayName = "SelectionToolbar";
