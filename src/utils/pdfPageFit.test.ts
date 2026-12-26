import { describe, expect, it } from "vitest";
import {
  MIN_FIT_PAGE_WIDTH,
  computeCanvasPixelRatio,
  computeFitPageWidth,
  computePageWidth,
  resolvePageFitMode,
  stepZoom,
} from "./pdfPageFit";

const A4_PORTRAIT = 595 / 842;
const SLIDE_16_9 = 16 / 9;

describe("computeFitPageWidth", () => {
  it("keeps the column width when a whole page already fits", () => {
    expect(
      computeFitPageWidth({
        columnWidth: 944,
        availableHeight: 900,
        pageAspectRatio: SLIDE_16_9,
      }),
    ).toBe(944);
  });

  it("narrows a 16:9 slide so it fits a short viewport", () => {
    // 440px of visible box only has room for a 782px-wide slide.
    expect(
      computeFitPageWidth({
        columnWidth: 944,
        availableHeight: 440,
        pageAspectRatio: SLIDE_16_9,
      }),
    ).toBe(782);
  });

  it("narrows a portrait page much harder than a slide", () => {
    expect(
      computeFitPageWidth({
        columnWidth: 944,
        availableHeight: 600,
        pageAspectRatio: A4_PORTRAIT,
      }),
    ).toBe(423);
  });

  it("stops narrowing at the readability floor", () => {
    expect(
      computeFitPageWidth({
        columnWidth: 944,
        availableHeight: 120,
        pageAspectRatio: A4_PORTRAIT,
      }),
    ).toBe(MIN_FIT_PAGE_WIDTH);
  });

  it("never widens a page past the column it sits in", () => {
    expect(
      computeFitPageWidth({
        columnWidth: 280,
        availableHeight: 100,
        pageAspectRatio: A4_PORTRAIT,
      }),
    ).toBe(280);
  });

  it("falls back to the column width before a page reports its aspect", () => {
    expect(
      computeFitPageWidth({
        columnWidth: 760,
        availableHeight: 400,
        pageAspectRatio: null,
      }),
    ).toBe(760);
  });

  it("falls back to the column width when the box height is unmeasured", () => {
    expect(
      computeFitPageWidth({
        columnWidth: 760,
        availableHeight: 0,
        pageAspectRatio: SLIDE_16_9,
      }),
    ).toBe(760);
  });

  it("reports nothing to render until the column is measured", () => {
    expect(
      computeFitPageWidth({
        columnWidth: 0,
        availableHeight: 800,
        pageAspectRatio: SLIDE_16_9,
      }),
    ).toBe(0);
  });
});

describe("computeFitPageWidth in width mode", () => {
  it("fills the column with a portrait page however short the box is", () => {
    expect(
      computeFitPageWidth({
        columnWidth: 944,
        availableHeight: 600,
        pageAspectRatio: A4_PORTRAIT,
        mode: "width",
      }),
    ).toBe(944);
  });

  it("still waits for the column to be measured", () => {
    expect(
      computeFitPageWidth({
        columnWidth: 0,
        availableHeight: 600,
        pageAspectRatio: A4_PORTRAIT,
        mode: "width",
      }),
    ).toBe(0);
  });
});

describe("resolvePageFitMode", () => {
  it("fills the width for a portrait page under auto", () => {
    expect(resolvePageFitMode("auto", A4_PORTRAIT)).toBe("width");
  });

  it("fits the whole page for a landscape page under auto", () => {
    expect(resolvePageFitMode("auto", SLIDE_16_9)).toBe("page");
  });

  it("fits the whole page for a square page under auto", () => {
    expect(resolvePageFitMode("auto", 1)).toBe("page");
  });

  it("fits the whole page under auto before the page reports its shape", () => {
    expect(resolvePageFitMode("auto", null)).toBe("page");
  });

  it("honours an explicit choice whatever the orientation", () => {
    expect(resolvePageFitMode("page", A4_PORTRAIT)).toBe("page");
    expect(resolvePageFitMode("width", SLIDE_16_9)).toBe("width");
  });
});

describe("computePageWidth", () => {
  const box = { columnWidth: 1280, availableHeight: 700, pageAspectRatio: A4_PORTRAIT };

  it("keeps auto at a comfortable width but lets fit-width fill the column", () => {
    expect(computePageWidth({ ...box, preference: "auto" })).toBe(1024);
    expect(computePageWidth({ ...box, preference: "width" })).toBe(1280);
  });

  it("scales a manual zoom from the column, within limits", () => {
    expect(computePageWidth({ ...box, preference: 1.5 })).toBe(1920);
    expect(computePageWidth({ ...box, preference: 99 })).toBe(3840);
    expect(computePageWidth({ ...box, columnWidth: 0, preference: 1.5 })).toBe(0);
  });
});

describe("stepZoom", () => {
  it("moves to the next 10% stop from any zoom", () => {
    expect(stepZoom(0.83, 1)).toBe(0.9);
    expect(stepZoom(0.83, -1)).toBe(0.8);
    expect(stepZoom(1.1, 1)).toBe(1.2);
    expect(stepZoom(0.7, -1)).toBe(0.6);
  });

  it("stops at the limits", () => {
    expect(stepZoom(3, 1)).toBe(3);
    expect(stepZoom(0.3, -1)).toBe(0.3);
  });
});

describe("computeCanvasPixelRatio", () => {
  const page = { pageAspectRatio: A4_PORTRAIT, devicePixelRatio: 2 };

  it("keeps the screen's sharpness at normal sizes", () => {
    expect(computeCanvasPixelRatio({ ...page, pageWidth: 1024, numPages: 200 })).toBe(2);
    expect(computeCanvasPixelRatio({ ...page, pageWidth: 1280, numPages: 4 })).toBe(2);
  });

  it("bounds each canvas and the whole document when zoomed in", () => {
    const pixels = (numPages: number) => {
      const ratio = computeCanvasPixelRatio({ ...page, pageWidth: 3000, numPages });
      return (3000 * ratio) ** 2 / A4_PORTRAIT;
    };
    expect(pixels(1)).toBeLessThanOrEqual(16_777_217);
    expect(pixels(16) * 16).toBeLessThanOrEqual(160_000_001);
  });
});
