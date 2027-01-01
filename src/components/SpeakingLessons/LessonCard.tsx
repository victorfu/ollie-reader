import { Link } from "react-router-dom";
import { AlertCircle, Image as ImageIcon, Loader2, RotateCw } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";
import type { SpeakingLesson } from "../../types/speakingLesson";
import { formatSpeakingTime } from "../../utils/speakingTime";
import { T } from "../common/T";

interface LessonCardProps {
  lesson: SpeakingLesson;
  coverUrl?: string;
  onRetry: (lesson: SpeakingLesson) => void;
  /** An upload or re-prepare for this lesson is running in this tab. */
  busy?: boolean;
  /** While choosing lessons, the card is a checkbox instead of a link. */
  selection?: { checked: boolean; onToggle: () => void };
}

export function LessonCard({ lesson, coverUrl, onRetry, busy = false, selection }: LessonCardProps) {
  const { t } = useLanguage();
  const { status, lastSession } = lesson;
  // Preparing/uploading with nothing running here means the tab that started it was closed.
  const stalled = (status === "preparing" || status === "uploading") && !busy;

  const details = (
    <>
    <div className="flex aspect-[4/3] items-center justify-center bg-base-200">
      {coverUrl ? (
        <img src={coverUrl} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        <ImageIcon size={20} className="text-muted-foreground" aria-hidden />
      )}
    </div>
    <div className="space-y-1 p-3">
      <h3 className="line-clamp-2 text-sm font-semibold">{lesson.titleEn}</h3>
      {lesson.titleZh && <p className="line-clamp-1 text-xs text-muted-foreground">{lesson.titleZh}</p>}
      {status === "uploaded" && (
        <p className="text-xs text-muted-foreground"><T k="speaking.card.uploaded" /></p>
      )}
      {status === "ready" && (
        <p className="text-xs text-success">
          {lastSession ? (
            <T k="speaking.card.spoke" params={{ time: formatSpeakingTime(lastSession.studentSpeakingSec, t), count: lesson.sessionCount }} />
          ) : (
            <span className="text-muted-foreground"><T k="speaking.card.notYet" /></span>
          )}
        </p>
      )}
    </div>
    </>
  );

  return (
    <div
      data-testid="lesson-card"
      className={`relative overflow-hidden rounded-[10px] border bg-background shadow-sm transition-shadow motion-safe:hover:shadow-lg ${
        selection?.checked ? "border-accent ring-2 ring-accent" : "border-border-hairline"
      }`}
    >
      {selection ? (
        <label className={`block ${busy ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
          <input type="checkbox" checked={selection.checked} disabled={busy} onChange={selection.onToggle}
            aria-label={lesson.titleEn} className="checkbox checkbox-primary absolute left-2 top-2 z-1 size-7 shadow-sm not-checked:bg-base-100" />
          {details}
        </label>
      ) : (
        <Link to={`/speaking/${lesson.id}`} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
          {details}
        </Link>
      )}
      {!selection && status !== "ready" && status !== "uploaded" && (
        <div className="flex items-center justify-between gap-2 border-t border-border-hairline px-3 py-2 text-xs" role="status">
          {status === "failed" || stalled ? (
            <>
              {status === "failed" ? (
                <span className="flex items-center gap-1 text-error">
                  <AlertCircle size={16} aria-hidden />
                  <T k="speaking.card.failed" />
                </span>
              ) : (
                <span className="text-muted-foreground">
                  <T k={status === "uploading" ? "speaking.card.uploading" : "speaking.card.preparing"} />
                </span>
              )}
              <button
                type="button"
                onClick={() => onRetry(lesson)}
                className="btn btn-ghost btn-sm min-h-11 gap-1"
              >
                <RotateCw size={16} aria-hidden />
                <T k="speaking.card.retry" />
              </button>
            </>
          ) : (
            <span className="flex items-center gap-1 text-muted-foreground">
              <Loader2 size={16} className="motion-safe:animate-spin" aria-hidden />
              <T k={status === "uploading" ? "speaking.card.uploading" : "speaking.card.preparing"} />
            </span>
          )}
        </div>
      )}
    </div>
  );
}
