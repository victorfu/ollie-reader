import { Eraser, Undo2 } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";
import { MARK_COLORS } from "../../types/bookMark";
import { MARK_SWATCH } from "./markColors";
import type { MarkTool } from "./MarkToolInput";

const BUTTON = "grid size-11 place-items-center rounded-full hover:bg-base-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-35 disabled:hover:bg-transparent";

export function MarkToolBar({ tool, onChange, canUndo, onUndo, onDone, raised }: {
  tool: MarkTool;
  onChange: (tool: MarkTool) => void;
  canUndo: boolean;
  onUndo: () => void;
  onDone: () => void;
  /** Leaves room for the button that stops reading aloud. */
  raised: boolean;
}) {
  const { t } = useLanguage();
  const divider = <span aria-hidden className="mx-1 h-6 w-px bg-border-hairline" />;
  return (
    <div role="toolbar" aria-label={t("reader.marks.tools")}
      className={`fixed left-1/2 z-50 flex -translate-x-1/2 items-center rounded-full border border-border-hairline bg-base-100 p-1 shadow-floating ${raised ? "bottom-20" : "bottom-6"}`}>
      {MARK_COLORS.map((color) => (
        <button key={color} type="button" onClick={() => onChange({ kind: "highlight", color })}
          aria-label={t(`reader.marks.color.${color}`)} aria-pressed={tool.kind === "highlight" && tool.color === color}
          className={`group ${BUTTON}`}>
          <span className={`size-6 rounded-full ${MARK_SWATCH[color]} ring-offset-2 ring-offset-base-100 group-aria-pressed:ring-2 group-aria-pressed:ring-base-content/60`} />
        </button>
      ))}
      <button type="button" onClick={() => onChange({ kind: "erase" })} aria-label={t("reader.marks.eraser")}
        title={t("reader.marks.eraser")} aria-pressed={tool.kind === "erase"}
        className={`${BUTTON} aria-pressed:bg-accent-tint aria-pressed:text-accent`}>
        <Eraser size={20} aria-hidden />
      </button>
      {divider}
      <button type="button" onClick={onUndo} disabled={!canUndo} aria-label={t("reader.marks.undo")}
        title={t("reader.marks.undo")} className={BUTTON}>
        <Undo2 size={20} aria-hidden />
      </button>
      <button type="button" onClick={onDone} className="btn btn-primary min-h-11 rounded-full px-4">{t("reader.marks.noteDone")}</button>
    </div>
  );
}
