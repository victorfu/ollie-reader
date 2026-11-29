import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { AlertCircle, ChevronLeft, ChevronRight, Loader2, Mic } from "lucide-react";
import { getLesson } from "../../services/speakingLessonService";
import { useSpeakingSession } from "../../hooks/useSpeakingSession";
import { useCoverUrls } from "../../hooks/useCoverUrls";
import { useLanguage } from "../../hooks/useLanguage";
import type { SpeakingLesson } from "../../types/speakingLesson";
import { logger } from "../../utils/logger";
import { T } from "../common/T";
import { PhaseProgress } from "./PhaseProgress";
import { TeacherOrb } from "./TeacherOrb";

const BTN = "inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] px-4 text-sm font-medium transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-50";

/** Next page index in `dir`, stepping over pages the topic card marks as skipped. */
function stepPage(lesson: SpeakingLesson, from: number, dir: 1 | -1): number {
  const skipped = new Set(lesson.topicCard?.pages.filter((p) => p.skip).map((p) => p.pageIndex));
  let i = from + dir;
  while (i >= 0 && i < lesson.pagePaths.length && skipped.has(i)) i += dir;
  return i >= 0 && i < lesson.pagePaths.length ? i : from;
}

function Classroom({ lesson }: { lesson: SpeakingLesson }) {
  const s = useSpeakingSession(lesson);
  const { t, language } = useLanguage();
  const urls = useCoverUrls(lesson.pagePaths);
  const title = language === "zh-TW" && lesson.titleZh ? lesson.titleZh : lesson.titleEn;
  const back = `/speaking/${lesson.id}`;

  useEffect(() => {
    if (s.error) logger.error("Classroom session error", s.error);
  }, [s.error]);

  if (s.phase === "saved" && s.sessionId) {
    return <Navigate to={`/speaking/${lesson.id}/sessions/${s.sessionId}`} replace />;
  }

  const inClass = s.phase === "live" || s.phase === "reconnecting";
  const pageUrl = urls[lesson.pagePaths[s.currentPage]];
  const busyKey =
    s.phase === "connecting" ? "speaking.class.connecting"
      : s.phase === "ending" ? "speaking.class.ending"
        : s.phase === "saving" || s.phase === "saved" ? "speaking.class.saving"
          : null;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-3">
      <header className="flex items-center gap-3 border-b border-border-hairline pb-3">
        <h1 className="max-w-[40%] shrink-0 truncate text-base font-semibold sm:text-lg">{title}</h1>
        <PhaseProgress segmentIndex={s.segmentIndex} />
        {inClass && (
          <button type="button" onClick={() => void s.end()} className={`${BTN} shrink-0 bg-error text-error-content shadow-sm`}>
            <T k="speaking.class.end" />
          </button>
        )}
      </header>

      <div className="relative flex min-h-[40vh] items-center justify-center overflow-hidden rounded-[10px] border border-border-hairline bg-black/5 shadow-sm dark:bg-white/5">
        {pageUrl ? (
          <img
            src={pageUrl}
            alt={t("speaking.class.pageImage", { page: s.currentPage + 1 })}
            className="max-h-[60vh] w-full object-contain"
          />
        ) : (
          <Loader2 size={24} className="motion-safe:animate-spin text-muted-foreground" aria-hidden />
        )}
        {inClass && (
          <>
            <button
              type="button"
              aria-label={t("speaking.class.prevPage")}
              onClick={() => s.setCurrentPage(stepPage(lesson, s.currentPage, -1))}
              className={`${BTN} absolute left-2 top-1/2 size-11 -translate-y-1/2 bg-background/80 px-0 shadow-sm backdrop-blur-md`}
            >
              <ChevronLeft size={20} aria-hidden />
            </button>
            <button
              type="button"
              aria-label={t("speaking.class.nextPage")}
              onClick={() => s.setCurrentPage(stepPage(lesson, s.currentPage, 1))}
              className={`${BTN} absolute right-2 top-1/2 size-11 -translate-y-1/2 bg-background/80 px-0 shadow-sm backdrop-blur-md`}
            >
              <ChevronRight size={20} aria-hidden />
            </button>
          </>
        )}
      </div>

      {s.phase === "idle" && (
        <div className="flex justify-center py-2">
          <button type="button" onClick={() => void s.start()} className={`${BTN} min-h-14 bg-accent px-12 text-lg text-white shadow-sm`}>
            <T k="speaking.class.start" />
          </button>
        </div>
      )}

      {busyKey && (
        <p role="status" className="flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
          <Loader2 size={16} className="motion-safe:animate-spin" aria-hidden />
          <T k={busyKey} />
        </p>
      )}

      {s.phase === "reconnecting" && (
        <div role="alert" className="flex flex-col items-center gap-2 py-2">
          <p className="text-sm text-muted-foreground"><T k="speaking.class.reconnecting" /></p>
          <button type="button" onClick={() => void s.reconnect()} className={`${BTN} bg-accent text-white shadow-sm`}>
            <T k="speaking.class.reconnect" />
          </button>
        </div>
      )}

      {s.phase === "error" && (
        <div role="alert" className="flex flex-col items-center gap-3 py-2 text-center">
          <p className="flex items-center gap-2 text-sm">
            <AlertCircle size={16} className="text-error" aria-hidden />
            <T k={s.saveFailed ? "speaking.class.saveFailed" : s.errorKind ? `speaking.class.errorKind.${s.errorKind}` : "speaking.class.error"} />
          </p>
          {!s.saveFailed && s.errorKind === "mic-denied" && (
            <p className="max-w-md text-sm text-muted-foreground"><T k="speaking.class.micHelp" /></p>
          )}
          {s.saveFailed && (
            <button type="button" onClick={() => void s.retrySave()} className={`${BTN} bg-accent text-white shadow-sm`}>
              <T k="speaking.class.retrySave" />
            </button>
          )}
          {!s.saveFailed && (
            <Link to={back} className={`${BTN} border border-border-hairline bg-background shadow-sm`}>
              <T k="speaking.class.backToLesson" />
            </Link>
          )}
        </div>
      )}

      {(inClass || s.phase === "ending") && (
        <div className="flex items-center gap-4 rounded-2xl border border-border-hairline bg-base-100 p-3 shadow-sm sm:gap-6 sm:p-5">
          <TeacherOrb level={s.teacherLevel} listening={s.studentSpeaking} live={s.phase === "live"} />
          <div className="min-w-0 flex-1 space-y-1 text-sm" aria-live="polite">
            {s.lastExchange.teacher && (
              <p className="break-words"><span className="font-semibold text-accent"><T k="speaking.class.teacher" /></span>{" "}{s.lastExchange.teacher}</p>
            )}
            {s.lastExchange.student && (
              <p className="break-words text-muted-foreground"><span className="font-semibold"><T k="speaking.class.you" /></span>{" "}{s.lastExchange.student}</p>
            )}
          </div>
          <div
            data-speaking={s.studentSpeaking}
            role="img"
            aria-label={t(s.studentSpeaking ? "speaking.class.micOn" : "speaking.class.micIdle")}
            className={`flex size-11 shrink-0 items-center justify-center rounded-full ${s.studentSpeaking ? "bg-success text-white motion-safe:animate-pulse" : "bg-black/5 text-muted-foreground dark:bg-white/10"}`}
          >
            <Mic size={20} aria-hidden />
          </div>
        </div>
      )}
    </div>
  );
}

export default function ClassroomPage() {
  const { lessonId = "" } = useParams();
  const [lesson, setLesson] = useState<SpeakingLesson | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");

  useEffect(() => {
    let cancelled = false;
    getLesson(lessonId)
      .then((found) => {
        if (cancelled) return;
        setLesson(found);
        setState(found ? "ready" : "missing");
      })
      .catch((e) => {
        logger.error("Classroom lesson load failed", e);
        if (!cancelled) setState("missing");
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId]);

  if (state === "ready" && lesson) return <Classroom key={lesson.id} lesson={lesson} />;
  return (
    <div className="mx-auto w-full max-w-5xl space-y-3 py-4 text-center">
      {state === "loading" ? (
        <p role="status" className="text-sm text-muted-foreground"><T k="speaking.class.loading" /></p>
      ) : (
        <>
          <p className="text-sm"><T k="speaking.class.notFound" /></p>
          <Link to="/speaking" className="text-sm text-accent"><T k="speaking.back" /></Link>
        </>
      )}
    </div>
  );
}
