import { X } from "lucide-react";
import { Fragment, useState, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useSpeechState } from "../../hooks/useSpeechState";
import { useLanguage } from "../../hooks/useLanguage";
import { T } from "../common/T";
import { isTranslationServiceError } from "../../services/translationErrors";

interface ClickableWordsProps {
  text: string;
  playbackPaused?: boolean;
  onLookupChange?: (open: boolean) => void;
  getWordDefinition: (
    word: string,
    signal?: AbortSignal,
  ) => Promise<string | null>;
}

export const ClickableWords = ({
  text,
  playbackPaused,
  onLookupChange,
  getWordDefinition,
}: ClickableWordsProps) => {
  const { speak } = useSpeechState();
  const { t } = useLanguage();
  const [activeWordIndex, setActiveWordIndex] = useState<number | null>(null);
  const [definition, setDefinition] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const activeWordIndexRef = useRef<number | null>(null);
  const lookupRequestIdRef = useRef(0);
  const lookupControllerRef = useRef<AbortController | null>(null);

  // Split text into words while preserving punctuation
  const splitTextIntoWords = (text: string): string[] => {
    // Split by spaces but keep punctuation attached to words
    return text.split(/\s+/).filter((word) => word.length > 0);
  };

  // Extract clean word without punctuation for lookup
  const cleanWord = (word: string): string => {
    return word.replace(/[^\w'-]/g, "").toLowerCase();
  };

  const clearLookup = useCallback(() => {
    lookupControllerRef.current?.abort();
    lookupControllerRef.current = null;
    lookupRequestIdRef.current += 1;
    activeWordIndexRef.current = null;
    setActiveWordIndex(null);
    setDefinition(null);
    setIsLoading(false);
  }, []);

  const handleCloseDropdown = useCallback(() => {
    clearLookup();
    onLookupChange?.(false);
  }, [clearLookup, onLookupChange]);

  const handleWordClick = useCallback(
    async (word: string, index: number, event: React.MouseEvent) => {
      event.stopPropagation();

      const clean = cleanWord(word);
      if (!clean) return;

      // Speaking a word on the shared channel would cancel the paused sentence.
      if (!onLookupChange) speak(clean);
      if (activeWordIndexRef.current === index) {
        handleCloseDropdown();
        return;
      }
      if (activeWordIndexRef.current === null) onLookupChange?.(true);

      const requestId = ++lookupRequestIdRef.current;
      lookupControllerRef.current?.abort();
      const controller = new AbortController();
      lookupControllerRef.current = controller;
      activeWordIndexRef.current = index;
      setActiveWordIndex(index);
      setDefinition(null);
      setIsLoading(true);

      try {
        const def = await getWordDefinition(clean, controller.signal);
        if (requestId !== lookupRequestIdRef.current) return;
        setDefinition(def);
      } catch (error) {
        if (requestId !== lookupRequestIdRef.current) return;
        console.error("Failed to get definition:", error);
        setDefinition(
          isTranslationServiceError(error) ? error.message : t("practice.sentence.noDefinition"),
        );
      } finally {
        if (requestId === lookupRequestIdRef.current) {
          lookupControllerRef.current = null;
          setIsLoading(false);
        }
      }
    },
    [speak, getWordDefinition, t, handleCloseDropdown, onLookupChange],
  );

  // Resuming from the player also dismisses the current definition.
  useEffect(() => {
    if (playbackPaused === false) clearLookup();
  }, [playbackPaused, clearLookup]);

  useEffect(() => clearLookup(), [text, clearLookup]);

  useEffect(
    () => () => {
      lookupControllerRef.current?.abort();
    },
    [],
  );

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
      handleCloseDropdown();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      popoverRef.current?.parentElement?.querySelector("button")?.focus({ preventScroll: true });
      handleCloseDropdown();
    };
    document.addEventListener("click", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("click", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [activeWordIndex, handleCloseDropdown, onLookupChange]);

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
      card.style.width = `min(${content ? 18 : 15}rem, ${bounds.width}px)`;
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

  const words = splitTextIntoWords(text);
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
                  className="z-50 overflow-y-auto rounded-xl border border-border-hairline bg-base-100 text-left text-base font-normal leading-normal text-base-content shadow-md [overflow-wrap:anywhere]">
                  <div className="px-3 pb-3">
                    <div className="flex justify-between items-center gap-2">
                      <span className={onLookupChange ? "font-semibold text-yellow-300" : "font-semibold text-accent"}>{clean}</span>
                      <button
                        type="button"
                        onClick={handleCloseDropdown}
                        className="group/close -mr-2 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-base-content/70 hover:text-base-content focus-visible:outline-2 focus-visible:outline-primary"
                        aria-label={t("practice.sentence.close")}
                      >
                        <span className="grid size-[26px] place-items-center rounded-full transition-colors group-hover/close:bg-base-content/10 group-focus-visible/close:bg-base-content/10">
                          <X size={16} aria-hidden />
                        </span>
                      </button>
                    </div>
                    {isLoading ? (
                      <div className="flex items-center gap-2 text-sm text-base-content/75">
                        <span className="loading loading-spinner loading-xs"></span>
                        <T k="practice.sentence.lookingUp" />
                      </div>
                    ) : definition ? (
                      <span className="text-sm text-base-content/90">
                        {definition}
                      </span>
                    ) : (
                      <span className="text-sm text-base-content/75">
                        <T k="practice.sentence.noDefinition" />
                      </span>
                    )}
                  </div>
                </div>
              )}
            </span>
          </Fragment>
        );
      })}
    </span>
  );
};
