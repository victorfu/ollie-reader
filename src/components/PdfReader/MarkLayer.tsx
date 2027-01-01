import { memo } from "react";
import { StickyNote } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";
import type { BookMark, MarkColor } from "../../types/bookMark";

const FILL: Record<MarkColor, string> = {
  yellow: "fill-yellow-300/70", green: "fill-green-300/70", pink: "fill-pink-300/70",
};

/** A single shape per mark, so lines that touch do not darken each other. */
function outline(rects: number[]): string {
  let path = "";
  for (let i = 0; i < rects.length; i += 4) {
    const [x, y, width, height] = rects.slice(i, i + 4);
    path += `M${x} ${y}h${width}v${height}h${-width}z`;
  }
  return path;
}

/** The square is as wide as the page, so one unit is the page width both across and down. */
export function MarkShapes({ marks }: { marks: Pick<BookMark, "id" | "color" | "rects">[] }) {
  return (
    <svg aria-hidden viewBox="0 0 1 1"
      className="pointer-events-none absolute left-0 top-0 z-1 aspect-square w-full overflow-visible mix-blend-multiply">
      {marks.map((mark) => <path key={mark.id} d={outline(mark.rects)} className={FILL[mark.color]} />)}
    </svg>
  );
}

/**
 * Highlights and note buttons over one page, placed in the same square as the
 * shapes: 100% is the page width both across and down.
 */
export const MarkLayer = memo(({ marks, onOpenNote }: {
  marks: BookMark[];
  onOpenNote: (mark: BookMark) => void;
}) => {
  const { t } = useLanguage();
  const noted = marks.filter(({ note }) => note);
  return (
    <>
      <MarkShapes marks={marks} />
      <div className="pointer-events-none absolute left-0 top-0 z-4 aspect-square w-full">
        {noted.map((mark, index) => {
          const y = mark.rects[1] + mark.rects[3] / 2;
          // In the margin, so no words are covered; notes on one line sit side by side.
          const beside = noted.slice(0, index).filter((other) => Math.abs(other.rects[1] - mark.rects[1]) < 0.03).length;
          return (
            <button key={mark.id} type="button" onClick={() => onOpenNote(mark)}
              aria-label={t("reader.marks.openNote", { text: mark.text.slice(0, 60) })} title={mark.note}
              className="pointer-events-auto absolute grid size-6 -translate-y-1/2 place-items-center rounded-md border border-border-hairline bg-base-100 text-accent shadow-sm hover:bg-base-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5"
              style={{ right: `${0.25 + beside * 1.75}rem`, top: `max(${y * 100}%, 0.75rem)` }}>
              <StickyNote size={14} aria-hidden />
            </button>
          );
        })}
      </div>
    </>
  );
});
MarkLayer.displayName = "MarkLayer";
