import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";

export function EntryNavigation({ index, total, more, onMove }: {
  index: number;
  total: number;
  more: boolean;
  onMove: (step: number) => void;
}) {
  const { t } = useLanguage();
  const button = "inline-flex size-11 items-center justify-center rounded-lg text-base-content hover:bg-accent-tint hover:text-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-25 disabled:pointer-events-none lg:size-9";
  return (
    <div className="flex items-center gap-1">
      <button type="button" className={button} disabled={index <= 0}
        aria-label={t("reader.vocab.previous")} title={t("reader.vocab.previous")} onClick={() => onMove(-1)}>
        <ChevronLeft className="size-5" />
      </button>
      <span className="min-w-12 text-center text-xs tabular-nums text-muted-foreground">
        {index + 1} / {total}{more && "+"}
      </span>
      <button type="button" className={button} disabled={index + 1 >= total}
        aria-label={t("reader.vocab.next")} title={t("reader.vocab.next")} onClick={() => onMove(1)}>
        <ChevronRight className="size-5" />
      </button>
    </div>
  );
}
