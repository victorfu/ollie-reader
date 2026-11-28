import { Link } from "react-router-dom";
import { AlertCircle, Image as ImageIcon, Loader2, RotateCw } from "lucide-react";
import type { SpeakingLesson } from "../../types/speakingLesson";
import { T } from "../common/T";

interface LessonCardProps {
  lesson: SpeakingLesson;
  coverUrl?: string;
  onRetry: (lesson: SpeakingLesson) => void;
}

export function LessonCard({ lesson, coverUrl, onRetry }: LessonCardProps) {
  const { status, lastSession } = lesson;
  const minutes = lastSession ? Math.max(1, Math.round(lastSession.studentSpeakingSec / 60)) : 0;

  return (
    <div
      data-testid="lesson-card"
      className="relative overflow-hidden rounded-[10px] border border-border-hairline bg-background shadow-sm transition-shadow motion-safe:hover:shadow-lg"
    >
      <Link to={`/speaking/${lesson.id}`} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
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
          {status === "ready" && (
            <p className="text-xs text-success">
              {lastSession ? (
                <T k="speaking.card.spoke" params={{ minutes, count: lesson.sessionCount }} />
              ) : (
                <span className="text-muted-foreground"><T k="speaking.card.notYet" /></span>
              )}
            </p>
          )}
        </div>
      </Link>
      {status !== "ready" && (
        <div className="flex items-center justify-between gap-2 border-t border-border-hairline px-3 py-2 text-xs" role="status">
          {status === "failed" ? (
            <>
              <span className="flex items-center gap-1 text-destructive">
                <AlertCircle size={16} aria-hidden />
                <T k="speaking.card.failed" />
              </span>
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
