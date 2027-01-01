import type { BookMark } from "../types/bookMark";
import { pdfRangeParts } from "./pdfParagraphText";

const round = (value: number) => Math.round(value * 1e5) / 1e5;

/** One box per line: words on the same line are separate runs, and often overlap. */
function lineBoxes(rects: DOMRect[], page: DOMRect): number[] {
  const lines: { left: number; top: number; right: number; bottom: number }[] = [];
  for (const { left, top, right, bottom, width, height } of rects) {
    if (width <= 0 || height <= 0) continue;
    const last = lines.at(-1);
    const shared = last ? Math.min(last.bottom, bottom) - Math.max(last.top, top) : 0;
    if (last && shared > Math.min(last.bottom - last.top, height) / 2
        && left - last.right < height && last.left - right < height) {
      last.left = Math.min(last.left, left);
      last.top = Math.min(last.top, top);
      last.right = Math.max(last.right, right);
      last.bottom = Math.max(last.bottom, bottom);
    } else {
      lines.push({ left, top, right, bottom });
    }
  }
  return lines.flatMap((line) => [
    line.left - page.left, line.top - page.top, line.right - line.left, line.bottom - line.top,
  ].map((value) => round(value / page.width)));
}

export type TextPassage = Pick<BookMark, "page" | "rects" | "text">;

/** The text of a range with its place on the page, one entry per page it covers. */
export function passagesOfRange(range: Range): TextPassage[] {
  return (pdfRangeParts(range) ?? []).flatMap(({ layer, text, ranges }) => {
    const surface = layer.closest("[data-pdf-page-surface]");
    const page = Number(layer.closest("[data-page-number]")?.getAttribute("data-page-number"));
    const box = surface?.getBoundingClientRect();
    if (!box?.width || !page || !text.trim()) return [];
    const rects = lineBoxes(ranges.flatMap((range) => [...range.getClientRects()]), box);
    return rects.length ? [{ page, text: text.trim(), rects }] : [];
  });
}

export function selectedPassages(selection: Selection | null): TextPassage[] {
  return selection?.rangeCount && !selection.isCollapsed ? passagesOfRange(selection.getRangeAt(0)) : [];
}

/** The newest mark that covers the whole passage. */
export function markCovering(passages: TextPassage[], marks: BookMark[]): BookMark | null {
  if (passages.length !== 1) return null;
  const [{ page, rects }] = passages;
  const covers = (mark: BookMark, left: number, right: number, y: number) => {
    for (let i = 0; i < mark.rects.length; i += 4) {
      const [x, top, width, height] = mark.rects.slice(i, i + 4);
      const slack = height / 10;
      if (left >= x - slack && right <= x + width + slack && y >= top && y <= top + height) return true;
    }
    return false;
  };
  return [...marks].reverse().find((mark) => {
    if (mark.page !== page) return false;
    for (let i = 0; i < rects.length; i += 4) {
      const [x, top, width, height] = rects.slice(i, i + 4);
      if (!covers(mark, x, x + width, top + height / 2)) return false;
    }
    return true;
  }) ?? null;
}
