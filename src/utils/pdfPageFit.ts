/**
 * Page-width maths for the reader's single-column viewer.
 *
 * react-pdf rasterises a page from a width alone — its height then follows from
 * the page's own aspect ratio. Rendering at the full column width therefore
 * produces a page taller than the scroll box on any short viewport, and no
 * whole page is ever visible however much surrounding chrome is trimmed. Capping
 * the width by the height the box can actually show is what makes "one page at
 * a time" possible on laptops and landscape phones.
 *
 * Pure so it can be tested without layout, which jsdom lacks.
 */

/**
 * How a page is sized in the column.
 * - `page`: the whole page fits the visible box (narrowed by height if needed).
 * - `width`: the page fills the column and is read by scrolling.
 */
export type PageFitMode = "page" | "width";

/**
 * What the reader chose; `auto` decides from the page's orientation, and a
 * number is a manual zoom relative to the column (1 = exactly as wide).
 */
export type PageFitPreference = "auto" | PageFitMode | number;

export const MIN_ZOOM = 0.3;
export const MAX_ZOOM = 3;
const ZOOM_STEP = 0.1;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Next 10% stop, so stepping from a fitted 83% lands on 90% or 80%. */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  const stops = Number((zoom / ZOOM_STEP).toFixed(2));
  const next = direction > 0 ? Math.floor(stops) + 1 : Math.ceil(stops) - 1;
  return clampZoom(Number((next * ZOOM_STEP).toFixed(2)));
}

/**
 * Resolves `auto` from the page shape. A landscape or square page (OIKID's
 * slides) loses little when fitted whole, but a portrait page such as A4 is
 * narrowed to well under half a laptop column, so its text becomes too small
 * to read — portrait pages fill the width instead. Before the page reports its
 * shape, `auto` resolves to `page`, which renders at the column width anyway.
 */
export function resolvePageFitMode(
  preference: "auto" | PageFitMode,
  pageAspectRatio: number | null,
): PageFitMode {
  if (preference !== "auto") return preference;
  if (
    pageAspectRatio !== null &&
    Number.isFinite(pageAspectRatio) &&
    pageAspectRatio > 0 &&
    pageAspectRatio < 1
  ) {
    return "width";
  }
  return "page";
}

/** Below this a fitted page stops being readable; scrolling is the better trade. */
export const MIN_FIT_PAGE_WIDTH = 320;

/**
 * Vertical chrome between the scroll box and the page canvas, from the classes
 * in PdfViewer: the box's own `p-3` (24), each section's `pt-2` (8), the sticky
 * page toolbar (44 at `sm`, 56 below it via `min-h-11`) and its `mb-2` (8).
 * Deliberately the taller, mobile figure — under-reporting the chrome is what
 * makes a page miss fitting by a few pixels.
 */
export const PAGE_CHROME_PX = 96;

interface FitPageWidthInput {
  /** Width of the single column, i.e. what the page used to render at. */
  columnWidth: number;
  /** Height the scroll box can show, chrome already subtracted. */
  availableHeight: number;
  /** originalWidth / originalHeight of the document's first page. */
  pageAspectRatio: number | null;
  /** `width` always fills the column; defaults to `page`. */
  mode?: PageFitMode;
}

/**
 * Widest render that still lets a whole page fit the visible box. Falls back to
 * the column width whenever the height or the aspect ratio is unknown — first
 * paint, jsdom, a document whose pages have not reported yet — so the viewer
 * never renders narrower than it would have without fitting.
 */
export function computeFitPageWidth({
  columnWidth,
  availableHeight,
  pageAspectRatio,
  mode = "page",
}: FitPageWidthInput): number {
  if (!Number.isFinite(columnWidth) || columnWidth <= 0) return 0;
  if (mode === "width") return columnWidth;
  if (
    pageAspectRatio === null ||
    !Number.isFinite(pageAspectRatio) ||
    pageAspectRatio <= 0
  ) {
    return columnWidth;
  }
  if (!Number.isFinite(availableHeight) || availableHeight <= 0) {
    return columnWidth;
  }

  const heightBoundWidth = availableHeight * pageAspectRatio;
  // A phone narrower than the readability floor keeps the column width: the
  // floor may never widen a page past the column it has to sit in.
  const floor = Math.min(columnWidth, MIN_FIT_PAGE_WIDTH);
  return Math.floor(Math.max(floor, Math.min(columnWidth, heightBoundWidth)));
}

/** Widest page `auto` picks: past this, lines get long on a large monitor. */
export const AUTO_MAX_PAGE_WIDTH = 1024;

/** The width every page renders at for the reader's choice. */
export function computePageWidth({
  preference,
  columnWidth,
  availableHeight,
  pageAspectRatio,
}: Omit<FitPageWidthInput, "mode"> & { preference: PageFitPreference }): number {
  if (typeof preference === "number") {
    if (!Number.isFinite(columnWidth) || columnWidth <= 0) return 0;
    return Math.round(columnWidth * clampZoom(preference));
  }
  return computeFitPageWidth({
    columnWidth:
      preference === "auto"
        ? Math.min(columnWidth, AUTO_MAX_PAGE_WIDTH)
        : columnWidth,
    availableHeight,
    pageAspectRatio,
    mode: resolvePageFitMode(preference, pageAspectRatio),
  });
}

/** iOS Safari refuses to draw a canvas with more pixels than this. */
const MAX_CANVAS_PIXELS = 16_777_216;
/** Every page stays mounted, so zooming shares one budget across them. */
const MAX_DOCUMENT_PIXELS = 160_000_000;

/**
 * Pixel ratio for the page canvases. Zooming in grows every page's canvas with
 * the square of the zoom, so sharpness gives way before memory runs out. Pages
 * no wider than `auto` would make them keep the screen's full ratio.
 */
export function computeCanvasPixelRatio({
  pageWidth,
  pageAspectRatio,
  numPages,
  devicePixelRatio,
}: {
  pageWidth: number;
  pageAspectRatio: number | null;
  numPages: number;
  devicePixelRatio: number;
}): number {
  if (!pageAspectRatio || pageWidth <= AUTO_MAX_PAGE_WIDTH) return devicePixelRatio;
  const autoPixels =
    (AUTO_MAX_PAGE_WIDTH * devicePixelRatio) ** 2 / pageAspectRatio;
  const budget = Math.min(
    MAX_CANVAS_PIXELS,
    Math.max(autoPixels, MAX_DOCUMENT_PIXELS / Math.max(1, numPages)),
  );
  return Math.min(
    devicePixelRatio,
    Math.sqrt((budget * pageAspectRatio) / pageWidth ** 2),
  );
}
