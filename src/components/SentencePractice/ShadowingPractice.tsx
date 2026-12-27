import type { SpeechStyle } from "../../types/sentencePractice";
import { useEffect, useLayoutEffect, useRef, useState, type JSX } from "react";
import {
  ArrowLeft, ArrowRight, Ear, Lightbulb, Mic, Play, RefreshCw, Square, ThumbsUp, X,
} from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";
import { useShadowingTurn } from "../../hooks/useShadowingTurn";
import { useShowChinese } from "../../hooks/useShowChinese";
import { getAllSpeechSentences } from "../../services/sentencePracticeService";
import type { PracticeSentence, Speech } from "../../types/sentencePractice";
import { SHADOWING_MAX_CHARS, SHADOWING_MAX_SECONDS } from "../../types/shadowing";
import { logger } from "../../utils/logger";
import { formatPodcastTime as formatTime } from "../../utils/podcastTime";

type Clip = "demo" | "mine";

const bigButton = "btn h-auto min-h-20 min-w-0 flex-col gap-1.5 rounded-xl px-2 py-3 text-base";
const footerButton = "btn min-h-14 gap-1.5 px-1 text-sm min-[360px]:text-base";

export default function ShadowingPractice({ speech, style, onClose }: { speech: Speech; style?: SpeechStyle; onClose(): void }): JSX.Element {
  const { t } = useLanguage();
  const [showChinese] = useShowChinese(speech.userId);
  const dialog = useRef<HTMLDialogElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [sentences, setSentences] = useState<PracticeSentence[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState<Clip | null>(null);

  const sentence = sentences?.[index] ?? null;
  const turn = useShadowingTurn(speech.userId, speech.id, sentence, style);
  const { demo, feedback } = turn;
  const recording = turn.phase === "recording";
  const tooLong = !!sentence && sentence.english.length > SHADOWING_MAX_CHARS;

  useLayoutEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  useEffect(() => {
    let cancelled = false;
    getAllSpeechSentences(speech.userId, speech.id).then((loaded) => {
      if (cancelled) return;
      setSentences(loaded);
      setLoadFailed(!loaded.length);
    }, (error) => {
      if (cancelled) return;
      logger.error("Could not load practice sentences", error);
      setLoadFailed(true);
    });
    return () => { cancelled = true; };
  }, [speech.userId, speech.id]);

  // Covers a clip started while the browser was still asking for the microphone.
  useEffect(() => {
    if (recording) audio.current?.pause();
  }, [recording]);

  useEffect(() => {
    const media = audio.current;
    return () => media?.pause(); // a detached element keeps playing
  }, []);

  function stopPlayback() {
    audio.current?.pause();
    setPlaying(null);
  }

  function togglePlayback(clip: Clip, url: string | null) {
    const media = audio.current;
    if (!media || !url) return;
    if (playing === clip) {
      stopPlayback();
      return;
    }
    media.src = url;
    setPlaying(clip);
    media.play().catch((error) => {
      if (error.name === "AbortError") return; // replaced or stopped
      logger.warn("Could not play practice audio", error);
      setPlaying(null);
    });
  }

  function toggleRecording() {
    stopPlayback();
    turn.toggleRecording();
  }

  function move(step: number) {
    stopPlayback();
    setIndex(index + step);
  }

  const clipButton = (clip: Clip, url: string | null, loading = false) => {
    const active = playing === clip && !recording;
    return (
      <button type="button" className={`${bigButton} btn-soft btn-primary`} aria-pressed={active}
        disabled={!url || recording} onClick={() => togglePlayback(clip, url)}>
        {loading ? <span className="loading loading-spinner" aria-hidden />
          : active ? <Square size={26} fill="currentColor" aria-hidden />
          : clip === "demo" ? <Play size={26} fill="currentColor" aria-hidden /> : <Ear size={26} aria-hidden />}
        {t(clip === "demo" ? "practice.shadow.listenDemo" : "practice.shadow.listenMine")}
      </button>
    );
  };

  return (
    <dialog
      ref={dialog}
      aria-label={t("practice.shadow.open")}
      onCancel={(event) => {
        event.preventDefault();
        event.currentTarget.close();
      }}
      onClose={onClose}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-background p-0 text-foreground"
    >
      <audio ref={audio}
        onPause={(event) => { if (event.currentTarget.paused) setPlaying(null); }}
        onEnded={() => setPlaying(null)} />
      <div className="flex h-full flex-col">
        <header className="flex shrink-0 items-center gap-3 border-b border-border-hairline px-4 py-2">
          <h2 className="min-w-0 flex-1 truncate font-semibold">{t("practice.shadow.open")}</h2>
          {sentence && (
            <p className="shrink-0 text-sm text-muted-foreground tabular-nums">
              {t("practice.shadow.progress", { current: index + 1, total: sentences!.length })}
            </p>
          )}
          <button type="button" className="btn btn-circle btn-ghost size-11 shrink-0"
            aria-label={t("practice.shadow.close")} onClick={() => dialog.current?.close()}>
            <X size={22} aria-hidden />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full max-w-3xl flex-col gap-6 p-4 sm:p-8">
            {loadFailed ? (
              <p role="alert" className="m-auto text-lg text-error">{t("practice.shadow.loadFailed")}</p>
            ) : !sentence ? (
              <span className="loading loading-spinner loading-lg m-auto" role="status"
                aria-label={t("practice.sentence.loadingMore")} />
            ) : (
              <>
                <div className="space-y-3 [overflow-wrap:anywhere]">
                  <p lang="en" className="text-2xl font-semibold leading-snug sm:text-4xl sm:leading-snug">
                    {sentence.english}
                  </p>
                  {showChinese && <p className="text-lg text-muted-foreground sm:text-xl">{sentence.chinese}</p>}
                </div>

                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 sm:gap-4">
                    {clipButton("demo", demo.url, !tooLong && demo.status === "loading")}
                    <button type="button" className={`${bigButton} ${recording ? "btn-error" : "btn-primary"}`}
                      disabled={!turn.canRecord} onClick={toggleRecording}>
                      {recording ? <Square size={26} fill="currentColor" aria-hidden /> : <Mic size={26} aria-hidden />}
                      {t(recording ? "practice.shadow.stop" : "practice.shadow.record")}
                    </button>
                    {clipButton("mine", turn.recordingUrl)}
                  </div>
                  {recording && (
                    <p className="flex items-center justify-center gap-2 tabular-nums">
                      <span className="size-3 rounded-full bg-error motion-safe:animate-pulse" aria-hidden />
                      {formatTime(turn.recordingSeconds)} / {formatTime(SHADOWING_MAX_SECONDS)}
                    </p>
                  )}
                  {tooLong ? (
                    <p role="status">{t("practice.shadow.tooLong")}</p>
                  ) : demo.status === "loading" ? (
                    <p role="status" className="text-sm text-muted-foreground">{t("practice.shadow.demoLoading")}</p>
                  ) : demo.status === "failed" && (
                    <div role="alert" className="flex flex-wrap items-center gap-3">
                      <span>{t("practice.shadow.demoFailed")}</span>
                      <button type="button" className="btn min-h-11" onClick={demo.retry}>
                        <RefreshCw size={18} aria-hidden />
                        {t("practice.demo.retry")}
                      </button>
                    </div>
                  )}
                  {turn.micError && <p role="alert">{turn.micError}</p>}
                </div>

                <div aria-live="polite">
                  {turn.phase !== "idle" && !recording && (
                    <section
                      className="space-y-3 rounded-[10px] border border-border-hairline bg-base-100 p-4 text-lg shadow-sm sm:p-6">
                      <h3 className="text-sm font-semibold text-muted-foreground">{t("practice.shadow.coach")}</h3>
                      {turn.phase === "listening" && (
                        <p className="flex items-center gap-3">
                          <span className="loading loading-dots" aria-hidden />
                          {t("practice.shadow.listening")}
                        </p>
                      )}
                      {turn.phase === "tooShort" && <p>{t("practice.shadow.tooShort")}</p>}
                      {turn.phase === "failed" && (
                        <div className="flex flex-wrap items-center gap-3">
                          <span>{t("practice.shadow.coachFailed")}</span>
                          {/* The coach compares with the demo, so that has to be ready first. */}
                          {demo.status === "ready" && (
                            <button type="button" className="btn btn-primary min-h-11" onClick={turn.retryFeedback}>
                              <RefreshCw size={18} aria-hidden />
                              {t("practice.shadow.retryCoach")}
                            </button>
                          )}
                        </div>
                      )}
                      {turn.phase === "done" && feedback && (
                        <>
                          {feedback.status === "unclear" ? <p>{t("practice.shadow.unclear")}</p> : (
                            <ul className="space-y-3 [overflow-wrap:anywhere]">
                              <li className="flex gap-3">
                                <ThumbsUp size={22} className="mt-1 shrink-0 text-success" aria-hidden />
                                <span className="min-w-0">{feedback.praise}</span>
                              </li>
                              {feedback.tips.map((tip, i) => (
                                <li key={i} className="flex gap-3">
                                  <Lightbulb size={22} className="mt-1 shrink-0 text-warning" aria-hidden />
                                  <span className="min-w-0"><strong>{tip.focus}</strong> {tip.advice}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                          {turn.elapsedMs !== null && (
                            <p className="text-xs text-muted-foreground">
                              {t("practice.shadow.trialTime", { seconds: (turn.elapsedMs / 1000).toFixed(1) })}
                            </p>
                          )}
                        </>
                      )}
                    </section>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {sentence && (
          <footer className="shrink-0 border-t border-border-hairline px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="mx-auto grid max-w-3xl grid-cols-3 gap-2 sm:gap-4">
              <button type="button" className={`${footerButton} btn-ghost`}
                disabled={index === 0} onClick={() => move(-1)}>
                <ArrowLeft size={20} aria-hidden />
                {t("practice.shadow.prev")}
              </button>
              {turn.recordingUrl && (
                <button type="button" className={footerButton}
                  disabled={!turn.canRecord} onClick={toggleRecording}>
                  <Mic size={20} aria-hidden />
                  {t("practice.shadow.again")}
                </button>
              )}
              <button type="button" className={`${footerButton} btn-ghost col-start-3`}
                disabled={index === sentences!.length - 1} onClick={() => move(1)}>
                {t("practice.shadow.next")}
                <ArrowRight size={20} aria-hidden />
              </button>
            </div>
          </footer>
        )}
      </div>
    </dialog>
  );
}
