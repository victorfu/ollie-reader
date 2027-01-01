import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BookMark } from "../types/bookMark";

const parts = vi.hoisted(() => ({ pdfRangeParts: vi.fn() }));
vi.mock("./pdfParagraphText", () => parts);
import { markCovering, passagesOfRange } from "./textMarks";

let layer: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = `<section data-page-number="4"><div data-pdf-page-surface><div class="textLayer"></div></div></section>`;
  layer = document.querySelector(".textLayer")!;
  layer.parentElement!.getBoundingClientRect = () => new DOMRect(100, 50, 1000, 1400);
});
afterEach(() => document.body.replaceChildren());

const select = (...rects: DOMRect[]) => {
  parts.pdfRangeParts.mockReturnValue([{ layer, text: " two lines ", ranges: [{ getClientRects: () => rects }] }]);
  return passagesOfRange(document.createRange());
};

it("joins the words of a line and measures in page widths", () => {
  expect(select(new DOMRect(200, 150, 50, 20), new DOMRect(255, 151, 45, 20), new DOMRect(200, 180, 300, 20))).toEqual([
    { page: 4, text: "two lines", rects: [0.1, 0.1, 0.1, 0.021, 0.1, 0.13, 0.3, 0.02] },
  ]);
});

it("keeps columns on the same line apart", () => {
  expect(select(new DOMRect(200, 150, 50, 20), new DOMRect(600, 150, 50, 20))[0].rects).toHaveLength(8);
});

it("finds the newest mark that holds the whole selection", () => {
  const mark = (id: string, page: number, rects: number[]) => ({ id, page, rects }) as BookMark;
  const marks = [mark("old", 4, [0.1, 0.1, 0.5, 0.02]), mark("new", 4, [0.1, 0.1, 0.3, 0.02]), mark("other", 5, [0, 0, 1, 1])];
  expect(markCovering(select(new DOMRect(210, 150, 50, 20)), marks)?.id).toBe("new");
  expect(markCovering(select(new DOMRect(450, 150, 100, 20)), marks)?.id).toBe("old");
  expect(markCovering(select(new DOMRect(650, 150, 100, 20)), marks)).toBeNull();
  expect(markCovering([], marks)).toBeNull();
});
