import { Fragment, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { useLookupQueue, type LookupOrAddWord } from "../../hooks/useLookupQueue";
import { useSpeechState } from "../../hooks/useSpeechState";
import { formatDefinitionsForDisplay } from "../../hooks/useVocabulary";
import { stripEdgePunctuation } from "../../utils/vocabularySearch";
import { LookupResultCard } from "../PdfReader/LookupResultCard";

interface ClickableWordsProps {
  text: string;
  playbackPaused?: boolean;
  onLookupChange?: (open: boolean) => void;
  /** The word book lookup: saved entries first, otherwise AI, which also saves the word. */
  lookupWord: LookupOrAddWord;
}

// Punctuation stays attached to the displayed word but is not looked up.
const cleanWord = (word: string) => {
  const clean = stripEdgePunctuation(word).replaceAll("’", "'").toLowerCase();
  return /[a-z]/.test(clean) ? clean : "";
};

export const ClickableWords = ({
  text,
  playbackPaused,
  onLookupChange,
  lookupWord,
}: ClickableWordsProps) => {
  const { speak } = useSpeechState();
  const [activeWordIndex, setActiveWordIndex] = useState<number | null>(null);
  const { lookups: [lookup], startLookup, dismissLookup } = useLookupQueue(lookupWord, formatDefinitionsForDisplay);

  const clearLookup = () => {
    if (lookup) dismissLookup(lookup.id);
    setActiveWordIndex(null);
  };
  const onClear = useEffectEvent(clearLookup);

  const handleCloseDropdown = () => {
    clearLookup();
    onLookupChange?.(false);
  };
  const onClose = useEffectEvent(handleCloseDropdown);

  const handleWordClick = (word: string, index: number, event: React.MouseEvent) => {
    event.stopPropagation();
    const clean = cleanWord(word);

    // Speaking a word on the shared channel would cancel the paused sentence.
    if (!onLookupChange) speak(clean);
    if (activeWordIndex === index) return handleCloseDropdown();
    if (activeWordIndex === null) onLookupChange?.(true);

    setActiveWordIndex(index);
    // The same word elsewhere in the sentence shares the request in progress.
    if (lookup?.status === "loading" && lookup.word === clean) return;
    if (lookup) dismissLookup(lookup.id);
    startLookup(clean, { sourceContext: text });
  };

  const retry = () => {
    if (!lookup) return;
    dismissLookup(lookup.id);
    startLookup(lookup.word, { sourceContext: text });
  };

  // Resuming from the player also dismisses the current definition.
  useEffect(() => {
    if (playbackPaused === false) onClear();
  }, [playbackPaused]);

  useEffect(() => () => onClear(), [text]);

  const groupRef = useRef<HTMLSpanElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activeWordIndex === null) return;
    const outside = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || popoverRef.current?.contains(target)) return;
      if (groupRef.current?.contains(target) && target.closest("button")) return;
      // Playback controls manage their own pause, resume and navigation.
      if (onLookupChange && target.closest("dialog header, dialog footer")) return;
      onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      popoverRef.current?.parentElement?.querySelector("button")?.focus({ preventScroll: true });
      onClose();
    };
    document.addEventListener("click", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("click", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [activeWordIndex, onLookupChange]);

  useLayoutEffect(() => {
    const card = popoverRef.current;
    const word = card?.parentElement;
    const content = word?.closest<HTMLElement>("[data-playback-content]");
    if (!card || !word) return;

    // A reordered list item can be transformed, so position relative to the word
    // there. The fullscreen dialog uses viewport coordinates.
    card.style.position = content ? "fixed" : "absolute";
    const position = () => {
      const bounds = content?.getBoundingClientRect() ?? {
        left: 12, right: document.documentElement.clientWidth - 12,
        top: 64, bottom: window.innerHeight - 12,
        width: document.documentElement.clientWidth - 24, height: window.innerHeight - 76,
      };
      const anchor = word.getBoundingClientRect();
      const gap = 6;
      const above = anchor.top - bounds.top - gap;
      const below = bounds.bottom - anchor.bottom - gap;
      const height = Math.min(bounds.height, Math.max(100, above, below));
      card.style.width = `min(20rem, ${bounds.width}px)`;
      const left = anchor.left + (anchor.width - card.offsetWidth) / 2;
      card.style.maxHeight = `${height}px`;
      // Prefer leaving the entire subtitle visible, especially on portrait phones.
      const subtitle = content?.firstElementChild?.getBoundingClientRect();
      let top = below >= card.offsetHeight || below >= above
        ? anchor.bottom + gap : anchor.top - gap - card.offsetHeight;
      if (subtitle && subtitle.height > 0) {
        if (subtitle.bottom + gap + card.offsetHeight <= bounds.bottom) {
          top = subtitle.bottom + gap;
        } else if (subtitle.top - gap - card.offsetHeight >= bounds.top) {
          top = subtitle.top - gap - card.offsetHeight;
        }
      }
      const x = Math.max(bounds.left, Math.min(left, bounds.right - card.offsetWidth));
      const y = Math.max(bounds.top, Math.min(top, bounds.bottom - card.offsetHeight));
      card.style.left = `${content ? x : x - anchor.left}px`;
      card.style.top = `${content ? y : y - anchor.top}px`;
      card.hidden = anchor.bottom < bounds.top || anchor.top > bounds.bottom;
    };

    position();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(position);
    if (content) observer?.observe(content);
    observer?.observe(card);
    observer?.observe(word);
    const scroller = content ?? window;
    scroller.addEventListener("scroll", position);
    window.addEventListener("resize", position);
    return () => {
      observer?.disconnect();
      scroller.removeEventListener("scroll", position);
      window.removeEventListener("resize", position);
    };
  }, [activeWordIndex]);

  const words = text.split(/\s+/).filter(Boolean);
  const highlight = onLookupChange
    ? "bg-yellow-300 text-slate-950"
    : "bg-accent-tint text-accent";

  return (
    <span ref={groupRef} className="inline">
      {words.map((word, index) => {
        const isActive = activeWordIndex === index;
        const clean = cleanWord(word);
        const isClickable = clean.length > 0;

        return (
          <Fragment key={index}>
            {index > 0 && " "}
            <span className="relative inline-block max-w-full [overflow-wrap:anywhere]">
              <button type="button" disabled={!isClickable} aria-expanded={isActive}
                onClick={
                  isClickable ? (e) => handleWordClick(word, index, e) : undefined
                }
                className={`max-w-full text-left [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-primary
                  ${
                    isClickable
                      ? "cursor-pointer rounded-md px-0.5 transition-colors duration-150 aria-[expanded=false]:hover:bg-accent-tint aria-[expanded=false]:hover:text-accent"
                      : ""
                  }
                  ${isActive ? highlight : ""}
                `}
              >
                {word}
              </button>

              {isActive && (
                <div ref={popoverRef} data-word-popover
                  className="z-50 overflow-y-auto rounded-lg bg-base-100 text-left text-base font-normal leading-normal text-base-content shadow-md [overflow-wrap:anywhere]">
                  {lookup && (
                    <LookupResultCard
                      key={lookup.id}
                      item={lookup}
                      showChinese
                      disableLayoutAnimation
                      onDismiss={handleCloseDropdown}
                      onRetry={retry}
                      onSpeak={onLookupChange ? undefined : speak}
                    />
                  )}
                </div>
              )}
            </span>
          </Fragment>
        );
      })}
    </span>
  );
};
