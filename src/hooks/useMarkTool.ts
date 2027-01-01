import { useCallback, useEffect, useState } from "react";
import type { MarkTool } from "../components/PdfReader/MarkToolInput";
import type { BookMark } from "../types/bookMark";
import { readMarkColor, writeMarkColor } from "../utils/markColorPreference";
import { markCovering, type TextPassage } from "../utils/textMarks";
import type { useBookMarks } from "./useBookMarks";

/** What one action changed: each mark before it, or null for a new one. */
type Step = { mark: BookMark; before: BookMark | null }[];

/** The highlighter and eraser. `tool` is null while reading normally. */
export function useMarkTool({ marks, save, remove }: Pick<ReturnType<typeof useBookMarks>, "marks" | "save" | "remove">, pdfUrl: string | null) {
  const [tool, setTool] = useState<MarkTool | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [url, setUrl] = useState(pdfUrl);
  if (url !== pdfUrl) {
    setUrl(pdfUrl);
    setTool(null);
    setSteps([]);
  }

  const choose = useCallback((next: MarkTool) => {
    if (next.kind === "highlight") writeMarkColor(next.color);
    setTool(next);
  }, []);
  const stop = useCallback(() => {
    setTool(null);
    setSteps([]);
  }, []);
  const toggle = useCallback(() => {
    if (tool) stop();
    else setTool({ kind: "highlight", color: readMarkColor() });
  }, [tool, stop]);

  const highlight = (passages: TextPassage[]) => {
    if (tool?.kind !== "highlight") return;
    const { color } = tool;
    const step: Step = [];
    for (const passage of passages) {
      const around = markCovering([passage], marks);
      if (around) {
        if (around.color === color) continue;
        step.push({ mark: around, before: around });
        save({ ...around, color });
        continue;
      }
      const mark: BookMark = { ...passage, id: crypto.randomUUID(), color, note: "", createdAt: Date.now() };
      // Going over a shorter highlight replaces it; one with a note stays.
      for (const inside of marks) {
        if (inside.note || !markCovering([inside], [mark])) continue;
        step.push({ mark: inside, before: inside });
        remove(inside);
      }
      step.push({ mark, before: null });
      save(mark);
    }
    if (step.length) setSteps((previous) => [...previous, step]);
  };

  const erase = (page: number, x: number, y: number) => {
    const mark = markCovering([{ page, rects: [x, y, 0, 0], text: "" }], marks);
    if (!mark) return;
    remove(mark);
    setSteps((previous) => [...previous, [{ mark, before: mark }]]);
  };

  const undo = () => {
    for (const { mark, before } of steps.at(-1) ?? []) {
      if (before) save(before);
      else remove(mark);
    }
    setSteps((previous) => previous.slice(0, -1));
  };

  useEffect(() => {
    if (!tool) return;
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") stop(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [tool, stop]);

  return { tool, toggle, choose, stop, highlight, erase, undo, canUndo: steps.length > 0 };
}
