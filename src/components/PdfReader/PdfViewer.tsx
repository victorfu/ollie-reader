import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { ChevronDown, Minus, Plus, Volume2 } from "lucide-react";
import { Document } from "react-pdf";
import { WindowedPage } from "./WindowedPage";
import { PassageTarget } from "./PassageTarget";
import type { PdfSource } from "../../utils/pdfSentences";
import { pdfDocumentOptions } from "../../utils/pdfConfig";
import {
  computeRestoredScrollTop,
  computeScrollRatio,
} from "../../utils/pdfScrollPosition";
import {
  MAX_ZOOM,
  MIN_ZOOM,
  PAGE_CHROME_PX,
  clampZoom,
  computeCanvasPixelRatio,
  computePageWidth,
  stepZoom,
  type PageFitPreference,
} from "../../utils/pdfPageFit";
import {
  readPdfFitPreference,
  writePdfFitPreference,
} from "../../utils/pdfFitPreference";
import { pdfParagraphText, pdfSelectionText, registerParagraphLayer } from "../../utils/pdfParagraphText";
import { selectWordAtPoint } from "../../utils/pdfTextSelection";
import {
  advancesFromStore,
  fitTextLayerRuns,
  type FontStore,
  type TextItemLike,
} from "../../utils/pdfTextLayerFit";
import { Tooltip } from "../common/Tooltip";
import { T } from "../common/T";
import { useLanguage } from "../../hooks/useLanguage";
import { SentencePlaybackHighlight, type SentencePlaybackTarget } from "./SentencePlaybackHighlight";
import { layerSentences, type Sentence } from "../../utils/pdfSentences";
import { SentenceHover } from "./SentenceHover";
import { CopyPagePromptButton } from "./CopyPagePromptButton";
import { MarkLayer } from "./MarkLayer";
import { MarkToolInput, type MarkTool } from "./MarkToolInput";
import type { TextPassage } from "../../utils/textMarks";
import type { BookMark } from "../../types/bookMark";

import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

interface PdfViewerProps {
  source?: PdfSource;
  url: string;
  onSpeak: (text: string) => void;
  onTextSelection: () => void;
  isLoadingAudio?: boolean;
  isSpeaking?: boolean;
  speakingText?: string | null;
  initialScrollPosition?: number | null;
  onScrollPositionChange?: (position: number) => void;
  marks?: BookMark[];
  onOpenNote?: (mark: BookMark) => void;
  /** While set, dragging and tapping draw or erase instead of selecting words. */
  markTool?: MarkTool | null;
  onHighlight?: (passages: TextPassage[]) => void;
  onErase?: (page: number, x: number, y: number) => void;
  /**
   * Controls rendered inside the viewer's own header row. The reader puts its
   * upload controls here rather than in a bar of their own: a second bar costs
   * ~116px of viewport, which on a short screen is most of what stops a whole
   * page from being visible at once.
   */
  headerActions?: ReactNode;
}

type LoadedPage = {
  pageNumber: number;
  commonObjs: FontStore;
};

type PointerStart = {
  pointerId: number;
  x: number;
  y: number;
};

const CLICK_DISTANCE_PX = 6;
const EMPTY_PDFJS_PAGES = new Map<number, string>();

/**
 * Trailing debounce for observer-driven width changes. Every mounted page is
 * re-rendered at the measured width, so a live drag of the vocabulary dock's
 * grip would otherwise re-rasterize the whole document on every pointermove.
 */
const WIDTH_SETTLE_MS = 120;

/** Pause after the last zoom step before the pages are redrawn sharp. */
const ZOOM_SETTLE_MS = 200;
const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const ZOOM_BUTTON =
  "inline-flex h-11 w-11 items-center justify-center rounded-md text-base-content/70 transition-all duration-200 hover:bg-base-content/10 hover:text-base-content active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-40 sm:h-8 sm:w-8";

/** A spot on a page and where on screen it must stay while the size changes. */
type ZoomAnchor = {
  surface: Element;
  fractionX: number;
  fractionY: number;
  x: number;
  y: number;
};

function isInteractiveAnnotationTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    Boolean(target.closest("a, button, [role='link'], .annotationLayer"))
  );
}

export const PdfViewer = memo(
  ({
    url,
    source,
    onSpeak,
    onTextSelection,
    isLoadingAudio,
    isSpeaking,
    speakingText,
    initialScrollPosition,
    onScrollPositionChange,
    marks,
    onOpenNote,
    markTool,
    onHighlight,
    onErase,
    headerActions,
  }: PdfViewerProps) => {
    const { t } = useLanguage();
    const [playbackTarget, setPlaybackTarget] = useState<(SentencePlaybackTarget & { url: string }) | null>(null);
    const speakSentence = useCallback((sentence: Sentence, layer: HTMLElement) => {
      const page = Number(layer.closest("[data-page-number]")?.getAttribute("data-page-number"));
      const index = layerSentences(layer).indexOf(sentence);
      setPlaybackTarget(page > 0 && index >= 0 ? { page, index, text: sentence.text, url } : null);
      onSpeak(sentence.text);
    }, [onSpeak, url]);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const measureRef = useRef<HTMLDivElement | null>(null);
    const pointerStartRef = useRef<PointerStart | null>(null);
    const scrollRestoredRef = useRef(false);
    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const widthTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const measuredWidthRef = useRef(0);
    const measuredHeightRef = useRef(0);
    const pendingScrollRatioRef = useRef<number | null>(null);
    const zoomAnchorRef = useRef<ZoomAnchor | null>(null);
    const zoomPointRef = useRef<{ x: number; y: number } | undefined>(undefined);
    const zoomTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const zoomRef = useRef(1);
    // Per page: the PDF.js page (whose store holds the loaded fonts) and its
    // text items, for re-laying the text layer once it renders.
    const loadedPagesRef = useRef(new Map<number, LoadedPage>());
    const textItemsRef = useRef(
      new Map<number, { items: TextItemLike[]; lang: string }>(),
    );
    const [documentState, setDocumentState] = useState({
      url,
      numPages: 0,
    });
    const [pdfReadyState, setPdfReadyState] = useState({
      url,
      ready: false,
    });
    const [columnMetrics, setColumnMetrics] = useState({
      width: 0,
      height: 0,
    });
    const [fitPreference, setFitPreference] =
      useState<PageFitPreference>(readPdfFitPreference);
    // While zooming, pages stay drawn at this width and are only scaled by CSS:
    // redrawing every mounted page on each step would stall the gesture.
    const [zoomBaseWidth, setZoomBaseWidth] = useState<number | null>(null);
    const [pageAspectState, setPageAspectState] = useState<{
      url: string;
      ratio: number | null;
    }>({ url, ratio: null });
    const [pdfJsPageState, setPdfJsPageState] = useState({
      url,
      pages: new Map<number, string>(),
    });
    // The PDF's /Lang, or "" when it has none — exactly the lang PDF.js tags
    // the canvas it measures text-layer runs on. The text layer's spans must
    // resolve their generic font (sans-serif, serif) under that same lang:
    // inheriting the app's "en" instead picks a different font whenever the
    // two disagree (a zh-TW PDF, or a zh-TW browser for a PDF without /Lang,
    // where "" falls back to the browser's locale), and every run is then
    // stretched to the wrong width, drifting selections off the glyphs. The
    // PDF.js viewer sets this on its viewer container for the same reason.
    const [pdfLangState, setPdfLangState] = useState({ url, lang: "" });

    const pageMarks = useMemo(() => {
      const byPage = new Map<number, BookMark[]>();
      for (const mark of marks ?? []) byPage.set(mark.page, [...(byPage.get(mark.page) ?? []), mark]);
      return byPage;
    }, [marks]);

    const numPages = documentState.url === url ? documentState.numPages : 0;
    const pdfReady = pdfReadyState.url === url && pdfReadyState.ready;
    const pdfJsPages =
      pdfJsPageState.url === url ? pdfJsPageState.pages : EMPTY_PDFJS_PAGES;
    const pdfLang = pdfLangState.url === url ? pdfLangState.lang : "";
    const pageAspectRatio =
      pageAspectState.url === url ? pageAspectState.ratio : null;

    // The width every page is shown at, and the one it is drawn at. They only
    // differ until a zoom settles.
    const pdfPageWidth = useMemo(
      () =>
        computePageWidth({
          preference: fitPreference,
          columnWidth: columnMetrics.width,
          availableHeight: columnMetrics.height - PAGE_CHROME_PX,
          pageAspectRatio,
        }),
      [columnMetrics, pageAspectRatio, fitPreference],
    );
    const drawnPageWidth = zoomBaseWidth ?? pdfPageWidth;
    const zoom =
      columnMetrics.width > 0 ? pdfPageWidth / columnMetrics.width : 1;
    const canvasPixelRatio = computeCanvasPixelRatio({
      pageWidth: drawnPageWidth,
      pageAspectRatio,
      numPages,
      devicePixelRatio: window.devicePixelRatio || 1,
    });

    // Remember what is under `point` (by default the top centre of the box, so
    // the line being read stays put) to scroll it back after the size changes.
    const captureZoomAnchor = useCallback((point?: { x: number; y: number }) => {
      const container = containerRef.current;
      if (!container) return;
      const box = container.getBoundingClientRect();
      const { x, y } = point ?? { x: box.left + box.width / 2, y: box.top };
      const surfaces = [
        ...container.querySelectorAll("[data-pdf-page-surface]"),
      ];
      const surface =
        surfaces.find((page) => page.getBoundingClientRect().bottom > y) ??
        surfaces.at(-1);
      const rect = surface?.getBoundingClientRect();
      if (!surface || !rect?.width || !rect.height) return;
      const anchorX = Math.min(rect.right, Math.max(rect.left, x));
      const anchorY = Math.min(rect.bottom, Math.max(rect.top, y));
      zoomAnchorRef.current = {
        surface,
        fractionX: (anchorX - rect.left) / rect.width,
        fractionY: (anchorY - rect.top) / rect.height,
        x: anchorX,
        y: anchorY,
      };
    }, []);

    const restoreZoomAnchor = useCallback(() => {
      const anchor = zoomAnchorRef.current;
      const container = containerRef.current;
      if (!anchor || !container) return false;
      const rect = anchor.surface.getBoundingClientRect();
      container.scrollLeft += rect.left + anchor.fractionX * rect.width - anchor.x;
      container.scrollTop += rect.top + anchor.fractionY * rect.height - anchor.y;
      return true;
    }, []);

    const cancelZoomTimer = useCallback(() => {
      if (zoomTimerRef.current) clearTimeout(zoomTimerRef.current);
      zoomTimerRef.current = null;
    }, []);

    const chooseFit = useCallback(
      (next: PageFitPreference) => {
        cancelZoomTimer();
        captureZoomAnchor();
        setZoomBaseWidth(null);
        setFitPreference(next);
        writePdfFitPreference(next);
      },
      [cancelZoomTimer, captureZoomAnchor],
    );

    const zoomTo = useCallback(
      (value: number, point?: { x: number; y: number }) => {
        const next = clampZoom(value);
        if (next === zoomRef.current) return;
        zoomRef.current = next;
        zoomPointRef.current = point;
        captureZoomAnchor(point);
        setZoomBaseWidth((previous) => previous ?? drawnPageWidth);
        setFitPreference(next);
        cancelZoomTimer();
        zoomTimerRef.current = setTimeout(() => {
          zoomTimerRef.current = null;
          writePdfFitPreference(next);
          captureZoomAnchor(zoomPointRef.current);
          // Synchronous, so react-pdf resizes its canvases and the anchor is
          // restored before the browser paints.
          flushSync(() => setZoomBaseWidth(null));
        }, ZOOM_SETTLE_MS);
      },
      [cancelZoomTimer, captureZoomAnchor, drawnPageWidth],
    );

    useLayoutEffect(() => {
      zoomRef.current = zoom;
      // The CSS-scaled preview is laid out already; keep the anchor in place.
      if (zoomBaseWidth !== null) restoreZoomAnchor();
    }, [zoom, zoomBaseWidth, restoreZoomAnchor]);

    useEffect(() => cancelZoomTimer, [cancelZoomTimer]);

    // A trackpad pinch arrives as a wheel event with ctrlKey set. React attaches
    // wheel listeners passively, which could not stop the browser's own zoom.
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;
      const handleWheel = (event: WheelEvent) => {
        if (!event.ctrlKey) return;
        event.preventDefault();
        // A mouse wheel notch reports ~100 where a pinch reports a few.
        const delta = Math.min(12, Math.max(-12, event.deltaY));
        zoomTo(zoomRef.current * Math.exp(-delta / 100), {
          x: event.clientX,
          y: event.clientY,
        });
      };
      container.addEventListener("wheel", handleWheel, { passive: false });
      return () => container.removeEventListener("wheel", handleWheel);
    }, [zoomTo]);

    // Measure a stable single-column viewport before mounting any Page,
    // and the height of the box that has to show a whole page — the render
    // width is bounded by both.
    useLayoutEffect(() => {
      const column = measureRef.current;
      const container = containerRef.current;
      if (!column || !container) return;

      const updateMetrics = () => {
        const nextWidth = Math.floor(column.clientWidth);
        if (nextWidth <= 0) return;
        const nextHeight = Math.floor(container.clientHeight);
        const previousWidth = measuredWidthRef.current;
        const previousHeight = measuredHeightRef.current;
        if (previousWidth === nextWidth && previousHeight === nextHeight) return;

        // Re-rendering every page at a new size changes the document's total
        // height, so a preserved scrollTop would land somewhere else entirely.
        // Remember the position as a fraction and restore it after the commit.
        if (previousWidth > 0) {
          const ratio = computeScrollRatio(
            container.scrollTop,
            container.scrollHeight,
          );
          if (ratio > 0) pendingScrollRatioRef.current = ratio;
        }

        measuredWidthRef.current = nextWidth;
        measuredHeightRef.current = nextHeight;
        setColumnMetrics({ width: nextWidth, height: nextHeight });
      };

      const clearWidthTimer = () => {
        if (widthTimerRef.current) {
          clearTimeout(widthTimerRef.current);
          widthTimerRef.current = null;
        }
      };

      // The first measurement must not wait — no page can mount without it.
      updateMetrics();

      const scheduleMetricsUpdate = () => {
        clearWidthTimer();
        widthTimerRef.current = setTimeout(() => {
          widthTimerRef.current = null;
          updateMetrics();
        }, WIDTH_SETTLE_MS);
      };

      if (typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(scheduleMetricsUpdate);
        observer.observe(column);
        observer.observe(container);
        return () => {
          observer.disconnect();
          clearWidthTimer();
        };
      }

      window.addEventListener("resize", scheduleMetricsUpdate);
      return () => {
        window.removeEventListener("resize", scheduleMetricsUpdate);
        clearWidthTimer();
      };
    }, []);

    useEffect(() => {
      scrollRestoredRef.current = false;
      pointerStartRef.current = null;
      pendingScrollRatioRef.current = null;
      loadedPagesRef.current.clear();
      textItemsRef.current.clear();
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      containerRef.current?.scrollTo({ top: 0, left: 0 });
    }, [url]);

    const handleDocumentLoadSuccess = useCallback(
      ({ numPages: loadedPages }: { numPages: number }) => {
        setDocumentState((previous) =>
          previous.url === url && previous.numPages === loadedPages
            ? previous
            : { url, numPages: loadedPages },
        );
      },
      [url],
    );

    // Fitting needs the document's shape, which only the PDF itself knows. One
    // page is enough: a mixed-orientation document is fitted to its first page,
    // which is still far closer than not fitting at all.
    const handlePageLoad = useCallback(
      (
        page: LoadedPage & { originalWidth: number; originalHeight: number },
      ) => {
        loadedPagesRef.current.set(page.pageNumber, page);
        if (page.pageNumber !== 1) return;
        const { originalWidth, originalHeight } = page;
        if (!originalWidth || !originalHeight) return;
        const ratio = originalWidth / originalHeight;
        setPageAspectState((previous) =>
          previous.url === url && previous.ratio === ratio
            ? previous
            : { url, ratio },
        );
      },
      [url],
    );

    // Re-lays a page's text layer from the PDF's real glyph advances. Runs
    // whose font the canvas has not loaded yet are skipped, so this runs both
    // when the text layer and when the canvas finishes, in whichever order.
    const fitPageTextLayer = useCallback((pageNumber: number) => {
      const page = loadedPagesRef.current.get(pageNumber);
      const text = textItemsRef.current.get(pageNumber);
      const layer = containerRef.current?.querySelector<HTMLElement>(
        `[data-page-number="${pageNumber}"] .textLayer`,
      );
      if (!page || !text || !layer) return;
      registerParagraphLayer(layer, text.items);
      fitTextLayerRuns(
        layer,
        text.items,
        (fontName) => advancesFromStore(page.commonObjs, fontName),
        { lang: text.lang },
      );
    }, []);

    const handleCanvasRender = useCallback(
      (page: LoadedPage) => {
        loadedPagesRef.current.set(page.pageNumber, page);
        fitPageTextLayer(page.pageNumber);
      },
      [fitPageTextLayer],
    );

    // One stable callback per page: react-pdf re-renders the whole text layer
    // whenever this callback's identity changes.
    const textLayerRenderHandlers = useMemo(
      () =>
        Array.from(
          { length: numPages },
          (_, index) => () => fitPageTextLayer(index + 1),
        ),
      [numPages, fitPageTextLayer],
    );

    const getPageText = useCallback(
      (pageNumber: number): string => pdfJsPages.get(pageNumber) || "",
      [pdfJsPages],
    );

    const handleScroll = useCallback(() => {
      if (!onScrollPositionChange) return;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }

      debounceTimerRef.current = setTimeout(() => {
        const container = containerRef.current;
        if (container) {
          onScrollPositionChange(container.scrollTop);
        }
        debounceTimerRef.current = null;
      }, 500);
    }, [onScrollPositionChange]);

    useEffect(() => {
      return () => {
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
        }
      };
    }, []);

    useEffect(() => {
      if (numPages <= 0 || pdfPageWidth <= 0 || pdfReady) return;
      const timer = setTimeout(
        () => setPdfReadyState({ url, ready: true }),
        300,
      );
      return () => clearTimeout(timer);
    }, [numPages, pdfPageWidth, pdfReady, url]);

    useEffect(() => {
      if (
        source ||
        !pdfReady ||
        initialScrollPosition == null ||
        initialScrollPosition <= 0 ||
        scrollRestoredRef.current
      ) {
        return;
      }

      containerRef.current?.scrollTo({
        top: initialScrollPosition,
        left: 0,
      });
      scrollRestoredRef.current = true;
    }, [pdfReady, initialScrollPosition, source]);

    // Put the reader back where they were after a width change re-rendered
    // every page. Deliberately a passive effect, not a layout one: react-pdf
    // sizes each canvas from its own passive effect, and React flushes child
    // effects before parent ones — a layout effect here would still measure the
    // pre-resize scrollHeight and restore nothing.
    useEffect(() => {
      const ratio = pendingScrollRatioRef.current;
      pendingScrollRatioRef.current = null;
      if (restoreZoomAnchor()) {
        zoomAnchorRef.current = null;
        return;
      }
      if (ratio === null) return;

      const container = containerRef.current;
      if (!container) return;
      container.scrollTo({
        top: computeRestoredScrollTop(
          ratio,
          container.scrollHeight,
          container.clientHeight,
        ),
        left: 0,
      });
    }, [pdfPageWidth, drawnPageWidth, restoreZoomAnchor]);

    useEffect(() => {
      // Native copy targets the focused element (often body), not necessarily
      // the PDF selection's container. Scope the document listener by range.
      const handleCopy = (event: ClipboardEvent) => {
        const target = event.target;
        if (target instanceof HTMLElement &&
            (target.closest("input, textarea") || target.isContentEditable)) return;
        const active = document.activeElement;
        if (active instanceof HTMLElement &&
            (active.matches("input, textarea") || active.isContentEditable)) return;
        const selection = window.getSelection();
        const container = containerRef.current;
        if (!selection?.rangeCount || !container || !event.clipboardData) return;
        const range = selection.getRangeAt(0);
        if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) return;
        const text = pdfSelectionText(selection);
        if (text === null) return;
        event.clipboardData.setData("text/plain", text);
        event.preventDefault();
      };
      document.addEventListener("copy", handleCopy);
      return () => document.removeEventListener("copy", handleCopy);
    }, []);

    const handlePointerDown = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        if (
          markTool ||
          event.button !== 0 ||
          event.isPrimary === false ||
          isInteractiveAnnotationTarget(event.target)
        ) {
          pointerStartRef.current = null;
          return;
        }
        pointerStartRef.current = {
          pointerId: event.pointerId,
          x: event.clientX,
          y: event.clientY,
        };
      },
      [markTool],
    );

    const handlePointerUp = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        const start = pointerStartRef.current;
        pointerStartRef.current = null;
        if (!start || start.pointerId !== event.pointerId) return;
        if (
          event.button !== 0 ||
          event.isPrimary === false ||
          isInteractiveAnnotationTarget(event.target)
        ) {
          return;
        }

        const selection = window.getSelection();
        if (selection && !selection.isCollapsed && selection.toString().trim()) {
          onTextSelection();
          return;
        }

        const distance = Math.hypot(
          event.clientX - start.x,
          event.clientY - start.y,
        );
        if (distance <= CLICK_DISTANCE_PX) {
          selectWordAtPoint(
            event.currentTarget,
            event.clientX,
            event.clientY,
          );
        }
        onTextSelection();
      },
      [onTextSelection],
    );

    // `auto` and in-between zooms are shown as the percentage they come to.
    const zoomChoice =
      fitPreference === "width" || fitPreference === "page"
        ? fitPreference
        : (ZOOM_PRESETS.find((preset) => preset === fitPreference) ?? "current");

    return (
      <div className="flex h-full w-full flex-col">
        {pdfReady && source && (
          <PassageTarget key={url} container={containerRef} source={source} />
        )}
        {markTool && onHighlight && onErase && (
          <MarkToolInput containerRef={containerRef} tool={markTool} onHighlight={onHighlight} onErase={onErase} />
        )}
        {!markTool && <SentenceHover key={`${url}:${pdfPageWidth}:${drawnPageWidth}`} containerRef={containerRef} onSpeak={onSpeak} onSentenceSpeak={speakSentence} layoutKey={`${url}:${pdfPageWidth}:${drawnPageWidth}`} />}
        {isSpeaking && playbackTarget?.url === url && speakingText === playbackTarget.text && (
          <SentencePlaybackHighlight key={`${url}:${playbackTarget.page}:${playbackTarget.index}`} containerRef={containerRef} target={playbackTarget} />
        )}
        <div className="sticky top-0 z-10 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-t-xl border-b border-border-hairline bg-base-200/90 px-3 py-2 backdrop-blur-md">
          {headerActions ?? (
            <span className="text-sm font-medium text-base-content">
              <T k="reader.viewer.title" />
            </span>
          )}
          <div className="flex items-center gap-2">
            <span className="hidden text-xs text-base-content/55 sm:inline">
              <T k="reader.viewer.hint" />
            </span>
            <div className="flex items-center">
              <Tooltip content={t("reader.viewer.zoomOut")} position="bottom">
                <button
                  type="button"
                  className={ZOOM_BUTTON}
                  aria-label={t("reader.viewer.zoomOut")}
                  disabled={zoom <= MIN_ZOOM}
                  onClick={() => zoomTo(stepZoom(zoomRef.current, -1))}
                >
                  <Minus className="h-4 w-4" strokeWidth={1.8} />
                </button>
              </Tooltip>
              <div className="relative">
                <select
                  aria-label={t("reader.viewer.zoom")}
                  value={zoomChoice}
                  onChange={(event) => {
                    const { value } = event.target;
                    chooseFit(
                      value === "width" || value === "page"
                        ? value
                        : Number(value),
                    );
                  }}
                  className="h-11 w-26 cursor-pointer appearance-none rounded-md border border-border-hairline bg-base-100 pl-2.5 pr-7 text-xs font-medium tabular-nums text-base-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:h-8"
                >
                  {zoomChoice === "current" && (
                    <option value="current" hidden>
                      {Math.round(zoom * 100)}%
                    </option>
                  )}
                  <option value="width">{t("reader.viewer.fitWidth")}</option>
                  <option value="page">{t("reader.viewer.fitPage")}</option>
                  {ZOOM_PRESETS.map((preset) => (
                    <option key={preset} value={preset}>
                      {preset * 100}%
                    </option>
                  ))}
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-base-content/60"
                />
              </div>
              <Tooltip content={t("reader.viewer.zoomIn")} position="bottom">
                <button
                  type="button"
                  className={ZOOM_BUTTON}
                  aria-label={t("reader.viewer.zoomIn")}
                  disabled={zoom >= MAX_ZOOM}
                  onClick={() => zoomTo(stepZoom(zoomRef.current, 1))}
                >
                  <Plus className="h-4 w-4" strokeWidth={1.8} />
                </button>
              </Tooltip>
            </div>
          </div>
        </div>
        {/* `relative` is load-bearing, not decoration: a static scroll container
            is not a containing block, so the absolutely positioned layers
            react-pdf puts on every page resolve against the reader root
            instead. Those escape this box's clip entirely and add their full
            height — 12k pixels for a 16-page document — to the page's
            scrollable area, which is then draggable from anywhere outside the
            PDF. */}
        <div
          ref={containerRef}
          onScroll={handleScroll}
          className="relative min-h-0 w-full flex-1 overflow-x-auto overflow-y-scroll overscroll-contain rounded-b-xl p-3"
        >
          <div
            ref={measureRef}
            data-pdf-measure="true"
            className="w-full"
          >
            <Document
              key={url}
              file={url}
              onLoadSuccess={handleDocumentLoadSuccess}
              options={pdfDocumentOptions}
              loading={
                <div className="grid h-64 w-full place-items-center text-base-content/60">
                  <span className="loading loading-spinner loading-md text-primary" />
                  <span className="mt-2 text-sm">
                    <T k="reader.viewer.loading" />
                  </span>
                </div>
              }
              error={
                <div className="m-3 rounded-lg border border-error/20 bg-error/10 px-4 py-3">
                  <p className="text-sm text-error">
                    <T k="reader.viewer.loadFailed" />
                  </p>
                </div>
              }
            >
              <div
                className="mx-auto flex flex-col gap-6"
                style={
                  drawnPageWidth > 0
                    ? {
                        width: drawnPageWidth,
                        zoom: pdfPageWidth / drawnPageWidth,
                      }
                    : undefined
                }
              >
                {Array.from({ length: numPages }, (_, index) => index + 1).map(
                  (pageNumber) => {
                    const pageText = getPageText(pageNumber);
                    const textAvailable = pageText.trim().length > 0;
                    return (
                      <section
                        key={`page-${pageNumber}`}
                        data-page-number={pageNumber}
                        className="overflow-visible rounded-xl bg-base-200/55 pt-2 shadow-soft"
                      >
                        <div className="mx-2 mb-2 flex min-h-11 flex-wrap items-center justify-between gap-2 px-2 py-1.5 sm:min-h-0">
                          <span className="rounded-lg bg-accent/10 px-2.5 py-1 text-xs font-semibold text-accent">
                            Page {pageNumber}
                          </span>
                          <div className="flex max-w-full flex-wrap items-center justify-end gap-1.5">
                            <CopyPagePromptButton
                              pageNumber={pageNumber}
                              text={pageText}
                            />
                            <Tooltip content={t("reader.page.readAloud")} position="bottom">
                              <button
                                type="button"
                                onClick={() => onSpeak(pageText)}
                                disabled={
                                  !textAvailable || isLoadingAudio
                                }
                                className="inline-flex h-11 w-11 items-center justify-center rounded-md bg-success/90 text-success-content shadow-sm transition-all duration-200 hover:bg-success active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-50 sm:h-8 sm:w-8"
                                aria-label={t("reader.page.readAloudLabel", { page: pageNumber })}
                              >
                                {isLoadingAudio ? (
                                  <span className="loading loading-spinner loading-xs" />
                                ) : (
                                  <Volume2
                                    className="size-4"
                                    strokeWidth={1.8}
                                  />
                                )}
                              </button>
                            </Tooltip>
                          </div>
                        </div>

                        <div
                          data-pdf-page-surface="true"
                          lang={pdfLang}
                          className="relative overflow-hidden rounded-lg bg-base-100 shadow-sm selection:bg-accent/25"
                          onPointerDown={handlePointerDown}
                          onPointerUp={handlePointerUp}
                          onPointerCancel={() => {
                            pointerStartRef.current = null;
                          }}
                        >
                          {drawnPageWidth > 0 ? (
                            <WindowedPage
                              root={containerRef}
                              pageNumber={pageNumber}
                              width={drawnPageWidth}
                              devicePixelRatio={canvasPixelRatio}
                              onLoadSuccess={handlePageLoad}
                              onRenderSuccess={handleCanvasRender}
                              onRenderTextLayerSuccess={
                                textLayerRenderHandlers[pageNumber - 1]
                              }
                              onGetTextSuccess={({ items, lang }) => {
                                const nextLang = lang ?? "";
                                textItemsRef.current.set(pageNumber, {
                                  items: items.filter(
                                    (item): item is TextItemLike & typeof item =>
                                      "str" in item,
                                  ),
                                  lang: nextLang,
                                });
                                setPdfLangState((previous) =>
                                  previous.url === url &&
                                  previous.lang === nextLang
                                    ? previous
                                    : { url, lang: nextLang },
                                );
                                const pageTextFromPdf = pdfParagraphText(
                                  items.filter((item) => "str" in item),
                                );
                                setPdfJsPageState((previousState) => {
                                  const previous =
                                    previousState.url === url
                                      ? previousState.pages
                                      : EMPTY_PDFJS_PAGES;
                                  if (
                                    previous.get(pageNumber) === pageTextFromPdf
                                  ) {
                                    return previousState;
                                  }
                                  const next = new Map(previous);
                                  next.set(pageNumber, pageTextFromPdf);
                                  return { url, pages: next };
                                });
                              }}
                              loading={
                                <div className="skeleton h-150 w-full rounded-lg" />
                              }
                            />
                          ) : (
                            <div className="skeleton h-150 w-full rounded-lg" />
                          )}
                          {onOpenNote && pageMarks.has(pageNumber) && (
                            <MarkLayer marks={pageMarks.get(pageNumber)!} onOpenNote={onOpenNote} />
                          )}
                        </div>
                      </section>
                    );
                  },
                )}
              </div>
            </Document>
          </div>
        </div>
      </div>
    );
  },
);

PdfViewer.displayName = "PdfViewer";
