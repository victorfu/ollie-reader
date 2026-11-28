import { LESSON_PHASES } from "../../../server/src/shared/speakingLesson";
import type { MessageKey } from "../../i18n/translate";
import { T } from "../common/T";
import { useLanguage } from "../../hooks/useLanguage";

interface PhaseProgressProps {
  segmentIndex: number;
}

/** Four-segment class progress bar: done / current / upcoming. No timer. */
export function PhaseProgress({ segmentIndex }: PhaseProgressProps) {
  const { t } = useLanguage();
  return (
    <ol aria-label={t("speaking.class.progress")} className="flex min-w-0 flex-1 items-center gap-1.5">
      {LESSON_PHASES.map((phase, i) => {
        const state = i < segmentIndex ? "done" : i === segmentIndex ? "current" : "upcoming";
        return (
          <li
            key={phase}
            data-state={state}
            aria-current={state === "current" ? "step" : undefined}
            className="flex min-w-0 flex-1 flex-col gap-1"
          >
            <span
              className={`h-1.5 rounded-full ${state === "upcoming" ? "bg-black/10 dark:bg-white/15" : "bg-accent"} ${state === "done" ? "opacity-60" : ""}`}
            />
            <span
              className={`hidden truncate text-xs sm:block ${state === "current" ? "font-semibold text-accent" : "text-muted-foreground"}`}
            >
              <T k={`speaking.class.phase.${phase}` as MessageKey} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}
