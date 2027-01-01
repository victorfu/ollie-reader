import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { MarkColor } from "../../types/bookMark";
import { wordRangeBetween, caretAtPoint, type Caret } from "../../utils/pdfTextSelection";
import { passagesOfRange, type TextPassage } from "../../utils/textMarks";
import { MarkShapes } from "./MarkLayer";

export type MarkTool = { kind: "highlight"; color: MarkColor } | { kind: "erase" };

interface MarkToolInputProps {
  containerRef: RefObject<HTMLDivElement | null>;
  tool: MarkTool;
  onHighlight: (passages: TextPassage[]) => void;
  /** A tap at a point on a page, in page widths from its top left corner. */
  onErase: (page: number, x: number, y: number) => void;
}

const TAP_DISTANCE_PX = 8;

/**
 * Turns a drag over the text into a highlight, drawn as it will be saved.
 *
 * A mouse or pen draws. Fingers draw too, and scroll with two, until a pen is
 * used: from then on fingers only scroll, so a resting hand leaves no marks.
 */
export function MarkToolInput({ containerRef, tool, onHighlight, onErase }: MarkToolInputProps) {
  const [draft, setDraft] = useState<TextPassage[]>([]);
  const latest = useRef({ tool, onHighlight, onErase });
  useEffect(() => { latest.current = { tool, onHighlight, onErase }; });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let penSeen = false;
    let stroke: { id: number; x: number; y: number; start: Caret | null; moved: boolean; passages: TextPassage[] } | null = null;
    let frame = 0;
    const fingers = new Map<number, { x: number; y: number }>();
    const touchAction = container.style.touchAction;
    container.style.touchAction = "none";

    const drop = () => {
      cancelAnimationFrame(frame);
      stroke = null;
      setDraft([]);
    };
    const extend = (x: number, y: number) => {
      if (!stroke || latest.current.tool.kind !== "highlight") return;
      const caret = caretAtPoint(container, x, y);
      if (!caret) return;
      stroke.start ??= caret;
      const range = wordRangeBetween(stroke.start, caret);
      if (range) stroke.passages = passagesOfRange(range);
    };
    const down = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest("[data-pdf-page-surface]") || target.closest("a, button")) return;
      if (event.pointerType === "pen" && !penSeen) {
        penSeen = true;
        container.style.touchAction = "pan-x pan-y";
      }
      if (event.pointerType === "touch") {
        if (penSeen) return;
        fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (fingers.size > 1) { drop(); return; }
      }
      if (event.button !== 0 || stroke) return;
      event.preventDefault();
      window.getSelection()?.removeAllRanges();
      stroke = { id: event.pointerId, x: event.clientX, y: event.clientY, start: null, moved: false, passages: [] };
      extend(event.clientX, event.clientY);
    };
    const move = (event: PointerEvent) => {
      const finger = fingers.get(event.pointerId);
      if (finger) {
        if (fingers.size > 1) {
          container.scrollLeft -= (event.clientX - finger.x) / fingers.size;
          container.scrollTop -= (event.clientY - finger.y) / fingers.size;
        }
        fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      }
      if (stroke?.id !== event.pointerId) return;
      const { clientX, clientY } = event;
      stroke.moved ||= Math.hypot(clientX - stroke.x, clientY - stroke.y) > TAP_DISTANCE_PX;
      if (!stroke.moved) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        extend(clientX, clientY);
        if (stroke) setDraft(stroke.passages);
      });
    };
    const up = (event: PointerEvent) => {
      fingers.delete(event.pointerId);
      if (stroke?.id !== event.pointerId) return;
      if (stroke.moved) extend(event.clientX, event.clientY);
      const { moved, passages } = stroke;
      drop();
      if (latest.current.tool.kind === "highlight") {
        if (passages.length) latest.current.onHighlight(passages);
        return;
      }
      const surface = event.target instanceof Element ? event.target.closest("[data-pdf-page-surface]") : null;
      const box = surface?.getBoundingClientRect();
      const page = Number(surface?.closest("[data-page-number]")?.getAttribute("data-page-number"));
      if (moved || !box?.width || !page) return;
      latest.current.onErase(page, (event.clientX - box.left) / box.width, (event.clientY - box.top) / box.width);
    };
    const cancel = (event: PointerEvent) => {
      fingers.delete(event.pointerId);
      if (stroke?.id === event.pointerId) drop();
    };
    // No text selection while drawing. Safari also scrolls with Apple Pencil
    // once fingers may scroll, unless its touches are held here.
    const holdPage = (event: TouchEvent) => {
      if (event.target instanceof Element && event.target.closest("a, button")) return;
      const stylus = [...event.changedTouches].some((touch) => (touch as Touch & { touchType?: string }).touchType === "stylus");
      if ((stylus || !penSeen) && event.cancelable) event.preventDefault();
    };
    const holdSelection = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("[data-pdf-page-surface]")) event.preventDefault();
    };

    container.addEventListener("pointerdown", down);
    container.addEventListener("mousedown", holdSelection);
    container.addEventListener("touchstart", holdPage, { passive: false });
    container.addEventListener("touchmove", holdPage, { passive: false });
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", cancel);
    return () => {
      cancelAnimationFrame(frame);
      container.style.touchAction = touchAction;
      container.removeEventListener("pointerdown", down);
      container.removeEventListener("mousedown", holdSelection);
      container.removeEventListener("touchstart", holdPage);
      container.removeEventListener("touchmove", holdPage);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", cancel);
    };
  }, [containerRef]);

  if (tool.kind !== "highlight") return null;
  return draft.map(({ page, rects }) => {
    const surface = containerRef.current?.querySelector(`[data-page-number="${page}"] [data-pdf-page-surface]`);
    return surface && createPortal(<MarkShapes marks={[{ id: "draft", color: tool.color, rects }]} />, surface, String(page));
  });
}
