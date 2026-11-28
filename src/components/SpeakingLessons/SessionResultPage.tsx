import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertCircle, Loader2, MicOff, RotateCw, Sparkles, Trash2 } from "lucide-react";
import { deleteSession, getSession, getSignedUrl } from "../../services/speakingLessonService";
import { getPendingAudio, retryPendingAudio } from "../../services/pendingSessionAudio";
import { useLanguage } from "../../hooks/useLanguage";
import type { Recast, SpeakingSession, TranscriptEntry } from "../../types/speakingLesson";
import { formatSpeakingTime } from "../../utils/speakingTime";
import { logger } from "../../utils/logger";
import { T } from "../common/T";
import { ConfirmModal } from "../common/ConfirmModal";

/** Map each recast to the index of the closest preceding student line (first student line if none precede). */
function placeRecasts(transcript: TranscriptEntry[], corrections: Recast[]): Map<number, Recast[]> {
  const placed = new Map<number, Recast[]>();
  const studentIdx = transcript.flatMap((e, i) => (e.speaker === "student" ? [i] : []));
  if (studentIdx.length === 0) return placed;
  for (const r of corrections) {
    let target = studentIdx[0];
    let bestStart = -Infinity;
    for (const i of studentIdx) {
      const start = transcript[i].startMs;
      if (start <= r.atMs && start >= bestStart) {
        target = i;
        bestStart = start;
      }
    }
    placed.set(target, [...(placed.get(target) ?? []), r]);
  }
  return placed;
}

function longestStudentLine(transcript: TranscriptEntry[]): string | undefined {
  let best: string | undefined;
  for (const e of transcript) {
    const text = e.text.trim();
    if (e.speaker === "student" && text && (!best || text.length > best.length)) best = text;
  }
  return best;
}

export default function SessionResultPage() {
  const { lessonId = "", sessionId = "" } = useParams();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [session, setSession] = useState<SpeakingSession | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [reloadKey, setReloadKey] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string>();
  const [retrying, setRetrying] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const found = await getSession(sessionId);
        if (cancelled) return;
        setSession(found);
        setPhase(found ? "ready" : "missing");
      } catch (e) {
        logger.error("Session load failed", e);
        if (!cancelled) setPhase("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId, reloadKey]);

  const audioPath = session?.audioPath;
  useEffect(() => {
    setAudioUrl(undefined);
    if (!audioPath) return;
    let cancelled = false;
    getSignedUrl(audioPath)
      .then((url) => {
        if (!cancelled) setAudioUrl(url);
      })
      .catch((e) => logger.error("Audio URL failed", e));
    return () => {
      cancelled = true;
    };
  }, [audioPath]);

  const placed = useMemo(
    () => (session ? placeRecasts(session.transcript, session.corrections) : new Map<number, Recast[]>()),
    [session],
  );

  const back = (
    <Link to="/speaking" className="inline-flex min-h-11 items-center text-sm text-accent">
      <T k="speaking.back" />
    </Link>
  );

  if (phase === "loading") {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4">
        {back}
        <p role="status" className="text-sm text-muted-foreground"><T k="speaking.loading" /></p>
      </div>
    );
  }
  if (phase !== "ready" || !session) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4">
        {back}
        <p role="alert" className="text-muted-foreground">
          <T k={phase === "error" ? "speaking.session.loadFailed" : "speaking.session.notFound"} />
        </p>
      </div>
    );
  }

  const seek = (ms: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, ms - (session.recordingOffsetMs ?? 0)) / 1000;
    if (audio.paused) {
      try {
        void Promise.resolve(audio.play()).catch((e) => logger.warn("Audio play blocked", e));
      } catch (e) {
        logger.warn("Audio play failed", e);
      }
    }
  };

  const retry = async () => {
    setRetrying(true);
    setRetryFailed(false);
    try {
      await retryPendingAudio(sessionId);
      setReloadKey((k) => k + 1);
    } catch (e) {
      logger.error("Audio retry failed", e);
      setRetryFailed(true);
    } finally {
      setRetrying(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError(false);
    try {
      await deleteSession(sessionId);
      navigate(`/speaking/${lessonId}`);
    } catch (e) {
      logger.error("Session delete failed", e);
      setDeleteError(true);
      setDeleting(false);
    }
  };

  const quote = longestStudentLine(session.transcript);
  const hasPending = !session.audioPath && getPendingAudio(sessionId) !== undefined;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      {back}

      <section className="space-y-4 rounded-[10px] border border-border-hairline bg-background p-4 shadow-sm">
        <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
          <Sparkles size={20} className="shrink-0 text-accent" aria-hidden />
          <T k="speaking.session.spoke" params={{ time: formatSpeakingTime(session.studentSpeakingSec, t) }} />
        </h1>
        {session.keywordsUsed.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {session.keywordsUsed.map((k) => (
              <li key={k} className="rounded-full border border-border-hairline bg-accent-tint px-3 py-1.5 text-sm font-semibold">
                {k}
              </li>
            ))}
          </ul>
        )}
        <p className="text-base">
          {quote ? <T k="speaking.session.praise" params={{ text: quote }} /> : <T k="speaking.session.praiseGeneric" />}
        </p>
        <Link to={`/speaking/${lessonId}/class`} className="btn btn-primary min-h-11 gap-2">
          <RotateCw size={16} aria-hidden />
          <T k="speaking.session.again" />
        </Link>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold"><T k="speaking.session.record" /></h2>

        {session.audioPath ? (
          audioUrl && <audio ref={audioRef} controls src={audioUrl} className="w-full" />
        ) : hasPending ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
            <AlertCircle size={16} aria-hidden />
            <T k="speaking.session.audioFailed" />
            <button type="button" onClick={() => void retry()} disabled={retrying} className="btn btn-ghost btn-sm min-h-11 gap-1">
              {retrying ? <Loader2 size={16} className="motion-safe:animate-spin" aria-hidden /> : <RotateCw size={16} aria-hidden />}
              <T k={retrying ? "speaking.session.audioRetrying" : "speaking.session.audioRetry"} />
            </button>
            {retryFailed && <span><T k="speaking.session.audioFailed" /></span>}
          </div>
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <MicOff size={16} aria-hidden />
            <T k="speaking.session.noAudio" />
          </p>
        )}

        {session.transcript.length === 0 ? (
          <p className="text-sm text-muted-foreground"><T k="speaking.session.noTranscript" /></p>
        ) : (
          <ul className="divide-y divide-border-hairline rounded-[10px] border border-border-hairline bg-background shadow-sm">
            {session.transcript.map((line, i) => {
              const isStudent = line.speaker === "student";
              return (
                <li key={i} data-testid="line" className="px-4 py-2">
                  <button
                    type="button"
                    onClick={() => seek(line.startMs)}
                    className="min-h-11 w-full rounded-[6px] text-left transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <span className={`block text-xs font-semibold ${isStudent ? "text-accent" : "text-muted-foreground"}`}>
                      <T k={isStudent ? "speaking.session.you" : "speaking.session.teacher"} />
                    </span>
                    <span className={isStudent ? "text-base" : "text-base text-muted-foreground"}>{line.text}</span>
                  </button>
                  {placed.get(i)?.map((r, j) => (
                    <p key={j} className="mt-1 rounded-[6px] bg-accent-tint px-3 py-2 text-sm">
                      <span className="font-semibold"><T k="speaking.session.better" /></span> {r.better}
                    </p>
                  ))}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="flex flex-wrap gap-2 border-t border-border-hairline pt-4">
        <button
          type="button"
          onClick={() => {
            setDeleteError(false);
            setConfirmOpen(true);
          }}
          className="btn btn-ghost min-h-11 gap-2 text-destructive"
        >
          <Trash2 size={16} aria-hidden />
          <T k="speaking.session.delete" />
        </button>
      </div>

      <ConfirmModal
        isOpen={confirmOpen}
        title={<T k="speaking.session.deleteTitle" />}
        message={<T k="speaking.session.deleteBody" />}
        confirmText={<T k="speaking.session.deleteConfirm" />}
        onConfirm={() => void handleDelete()}
        onCancel={() => setConfirmOpen(false)}
        isLoading={deleting}
        errorMessage={deleteError ? t("speaking.session.deleteFailed") : null}
      />
    </div>
  );
}
