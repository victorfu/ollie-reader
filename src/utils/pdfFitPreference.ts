import { MAX_ZOOM, MIN_ZOOM, type PageFitPreference } from "./pdfPageFit";

export const PDF_FIT_PREFERENCE_KEY = "ollie-reader-pdf-fit-mode";

/**
 * Kept per device rather than per account: whether a whole page is readable
 * depends on the screen, so a laptop and a large monitor may want different
 * choices.
 */
export function readPdfFitPreference(): PageFitPreference {
  try {
    const stored = localStorage.getItem(PDF_FIT_PREFERENCE_KEY);
    if (stored === "page" || stored === "width" || stored === "auto") {
      return stored;
    }
    const zoom = Number(stored);
    if (zoom >= MIN_ZOOM && zoom <= MAX_ZOOM) return zoom;
  } catch {
    // localStorage not available
  }
  return "auto";
}

export function writePdfFitPreference(preference: PageFitPreference): void {
  try {
    localStorage.setItem(PDF_FIT_PREFERENCE_KEY, String(preference));
  } catch {
    // localStorage not available
  }
}
