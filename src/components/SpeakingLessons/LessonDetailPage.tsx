import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertCircle, Headphones, Image as ImageIcon, Loader2, MicOff, Play, RotateCw, Trash2 } from "lucide-react";
import { deleteLesson, getLesson, listSessions } from "../../services/speakingLessonService";
import { useLessonUpload } from "../../hooks/useLessonUpload";
import { useCoverUrls } from "../../hooks/useCoverUrls";
import { useLanguage } from "../../hooks/useLanguage";
import type { SpeakingLesson, SpeakingSession } from "../../types/speakingLesson";
import type { MessageKey } from "../../i18n/translate";
import { formatSpeakingTime } from "../../utils/speakingTime";
import { logger } from "../../utils/logger";
import { T } from "../common/T";
import { SpeakButton } from "../common/SpeakButton";
import { ConfirmModal } from "../common/ConfirmModal";

/** Preparing keeps running after its page is left, so a later visit checks back until it is done. */
const PREPARING_POLL_MS = 5000;
const PREPARING_POLL_LIMIT = 30;

type MicState = PermissionState | "unknown";

/** Mic permission without requesting it; unsupported or failing queries count as "prompt". */
function useMicPermission(): MicState {
  const [state, setState] = useState<MicState>("unknown");
  useEffect(() => {
    let cancelled = false;
    let status: PermissionStatus | undefined;
    const onChange = () => {
      if (status && !cancelled) setState(status.state);
    };
    (async () => {
      try {
        if (!navigator.permissions?.query) {
          if (!cancelled) setState("prompt");
          return;
        }
        status = await navigator.permissions.query({ name: "microphone" as PermissionName });
        if (cancelled) return;
        setState(status.state);
        status.addEventListener("change", onChange);
      } catch {
        if (!cancelled) setState("prompt");
      }
    })();
    return () => {
      cancelled = true;
      status?.removeEventListener("change", onChange);
    };
  }, []);
  return state;
}

export default function LessonDetailPage() {
  const { lessonId = "" } = useParams();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { items, reprepare } = useLessonUpload();
  const mic = useMicPermission();
  const [lesson, setLesson] = useState<SpeakingLesson | null>(null);
  const [sessions, setSessions] = useState<SpeakingSession[]>([]);
  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(false);

  // Reload once a re-prepare run for this lesson settles.
  const myItem = items.find((i) => i.lessonId === lessonId);
  const settled = myItem?.state === "done" || myItem?.state === "failed";
  const [polls, setPolls] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [found, past] = await Promise.all([getLesson(lessonId), listSessions(lessonId)]);
        if (cancelled) return;
        setLesson(found);
        setSessions(past);
        setPhase(found ? "ready" : "missing");
      } catch (e) {
        logger.error("Lesson load failed", e);
        if (!cancelled) setPhase("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [lessonId, settled, polls]);

  // The first visit prepares the lesson. A failed run is only retried by the user.
  const needsPrepare = lesson?.id === lessonId && lesson.status === "uploaded" && !myItem;
  useEffect(() => {
    if (needsPrepare) reprepare(lessonId);
  }, [needsPrepare, lessonId, reprepare]);

  const preparingElsewhere = lesson?.status === "preparing" && !myItem;
  useEffect(() => {
    if (!preparingElsewhere || polls >= PREPARING_POLL_LIMIT) return;
    const timer = setTimeout(() => setPolls((n) => n + 1), PREPARING_POLL_MS);
    return () => clearTimeout(timer);
  }, [preparingElsewhere, polls]);

  const coverUrls = useCoverUrls([lesson?.coverPath]);
  const coverUrl = lesson?.coverPath ? coverUrls[lesson.coverPath] : undefined;

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError(false);
    try {
      await deleteLesson(lessonId);
      navigate("/speaking");
    } catch (e) {
      logger.error("Lesson delete failed", e);
      setDeleteError(true);
      setDeleting(false);
    }
  };

  const back = (
    <Link to="/speaking" className="inline-flex min-h-11 items-center text-sm text-accent">
      <T k="speaking.back" />
    </Link>
  );

  if (phase === "loading") {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-4">
        {back}
        <p role="status" className="text-sm text-muted-foreground"><T k="speaking.loading" /></p>
      </div>
    );
  }
  if (phase !== "ready" || !lesson) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-4">
        {back}
        <p role="alert" className="text-muted-foreground">
          <T k={phase === "error" ? "speaking.detail.loadFailed" : "speaking.detail.notFound"} />
        </p>
      </div>
    );
  }

  const isReady = lesson.status === "ready";
  const micDenied = mic === "denied";
  const busy = myItem !== undefined && !settled;
  const failedRun = myItem?.state === "failed";
  const canStart = isReady && !micDenied && !busy;
  const runReprepare = () => {
    try {
      void Promise.resolve(reprepare(lessonId)).catch((e) => logger.error("Re-prepare failed", e));
    } catch (e) {
      logger.error("Re-prepare failed", e);
    }
  };
  const card = lesson.topicCard;
  const statusKey: MessageKey =
    lesson.status === "uploading" ? "speaking.detail.status.uploading"
    : lesson.status === "failed" ? "speaking.detail.status.failed"
    : "speaking.detail.status.preparing";
  const startClass = "btn btn-primary min-h-11 gap-2";

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      {back}

      <div className="overflow-hidden rounded-[10px] border border-border-hairline bg-background shadow-sm">
        <div className="flex aspect-[16/7] items-center justify-center bg-base-200">
          {coverUrl ? (
            <img src={coverUrl} alt="" className="size-full object-cover" />
          ) : (
            <ImageIcon size={20} className="text-muted-foreground" aria-hidden />
          )}
        </div>
        <div className="space-y-1 p-4">
          <h1 className="text-3xl font-semibold tracking-tight">{lesson.titleEn}</h1>
          {lesson.titleZh && <p className="text-muted-foreground">{lesson.titleZh}</p>}
        </div>
      </div>

      {card && (
        <section className="space-y-4 rounded-[10px] border border-border-hairline bg-background p-4 shadow-sm">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold"><T k="speaking.detail.summary" /></h2>
            <p>{card.summary}</p>
          </div>
          {card.keywords.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-xl font-semibold"><T k="speaking.detail.keywords" /></h2>
              <ul className="flex flex-wrap gap-2">
                {card.keywords.map((k) => (
                  <li key={k.word} className="inline-flex items-center gap-1 rounded-full border border-border-hairline bg-accent-tint py-1 pl-1 pr-3 text-sm">
                    <SpeakButton text={k.word} label={t("speak.playText", { text: k.word })} replayOnClick />
                    <span className="font-semibold">{k.word}</span>
                    <span className="ml-1 text-muted-foreground">{k.meaningZh}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <section className="space-y-3">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Headphones size={16} aria-hidden />
          <T k="speaking.detail.headphones" />
        </p>
        {canStart ? (
          <Link to={`/speaking/${lesson.id}/class`} className={startClass}>
            <Play size={16} aria-hidden />
            <T k="speaking.detail.start" />
          </Link>
        ) : (
          <button type="button" disabled className={startClass}>
            <Play size={16} aria-hidden />
            <T k="speaking.detail.start" />
          </button>
        )}
        {!isReady && !busy && (
          <p role="status" className="flex items-center gap-1 text-sm text-muted-foreground">
            {lesson.status !== "failed" && <Loader2 size={16} className="motion-safe:animate-spin" aria-hidden />}
            {t("speaking.detail.notReady", { status: t(statusKey) })}
          </p>
        )}
        {micDenied && (
          <p role="alert" className="flex items-start gap-2 text-sm text-error">
            <MicOff size={16} className="mt-0.5 shrink-0" aria-hidden />
            <T k="speaking.detail.micDenied" />
          </p>
        )}
      </section>

      {busy && myItem && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 size={16} className="motion-safe:animate-spin" aria-hidden />
          <T k={card ? (`speaking.queue.${myItem.state}` as MessageKey) : "speaking.detail.firstPrepare"} />
        </p>
      )}
      {failedRun && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-error">
          <AlertCircle size={16} aria-hidden />
          <T k="speaking.detail.reprepareFailed" />
          <button type="button" onClick={runReprepare} className="btn btn-ghost btn-sm min-h-11 gap-1">
            <RotateCw size={16} aria-hidden />
            <T k="speaking.card.retry" />
          </button>
        </div>
      )}

      <section className="space-y-2">
        <h2 className="text-xl font-semibold"><T k="speaking.detail.sessions" /></h2>
        {sessions.length === 0 ? (
          <p className="text-sm text-muted-foreground"><T k="speaking.detail.noSessions" /></p>
        ) : (
          <ul className="divide-y divide-border-hairline rounded-[10px] border border-border-hairline bg-background shadow-sm">
            {sessions.map((s) => (
              <li key={s.id}>
                <Link
                  to={`/speaking/${lesson.id}/sessions/${s.id}`}
                  className="flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-sm transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span>{s.endedAt.toLocaleDateString()}</span>
                  <span className="text-muted-foreground">{formatSpeakingTime(s.studentSpeakingSec, t)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex flex-wrap gap-2 border-t border-border-hairline pt-4">
        <button
          type="button"
          onClick={runReprepare}
          disabled={busy}
          className="btn btn-outline min-h-11 gap-2"
        >
          <RotateCw size={16} aria-hidden />
          <T k="speaking.detail.reprepare" />
        </button>
        <button
          type="button"
          onClick={() => {
            setDeleteError(false);
            setConfirmOpen(true);
          }}
          className="btn btn-ghost min-h-11 gap-2 text-error"
        >
          <Trash2 size={16} aria-hidden />
          <T k="speaking.detail.delete" />
        </button>
      </div>

      <ConfirmModal
        isOpen={confirmOpen}
        title={<T k="speaking.detail.deleteTitle" />}
        message={<T k="speaking.detail.deleteBody" />}
        confirmText={<T k="speaking.detail.deleteConfirm" />}
        onConfirm={() => void handleDelete()}
        onCancel={() => setConfirmOpen(false)}
        isLoading={deleting}
        errorMessage={deleteError ? t("speaking.detail.deleteFailed") : null}
      />
    </div>
  );
}
