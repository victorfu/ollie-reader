import { Suspense, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Square, Download, Mic, MicVocal, Play, RefreshCw, X } from "lucide-react";
import { SpeechPlaybackDialog } from "./SpeechPlaybackDialog";
import { CopySentenceButton } from "./CopySentenceButton";
import { ClickableWords } from "./ClickableWords";
import { PlaybackStatus, type PlaybackPhase } from "./PlaybackStatus";
import { SpeechActionButton } from "./SpeechActionButton";
import { Tooltip } from "../common/Tooltip";
import { useLanguage } from "../../hooks/useLanguage";
import { useSpeechState } from "../../hooks/useSpeechState";
import { createSpeechDemo, hasSpeechDemo, type DemoResult, type DemoStage } from "../../services/speechDemo";
import type { PracticeSentence, Speech, SpeechStyle } from "../../types/sentencePractice";
import { SpeechDemoPlayer } from "./SpeechDemoPlayer";
import { lazyWithReload } from "../../utils/lazyWithReload";
import { logger } from "../../utils/logger";
import { speechDisplayTitle } from "../../utils/speechTitle";

const ShadowingPractice = lazyWithReload(() => import("./ShadowingPractice"));

type DemoState =
  | { phase: "preparing"; stage: DemoStage; done: number; total: number }
  | { phase: "uploading" }
  | { phase: "ready"; fullscreen: boolean; url: string; result: DemoResult; retrying?: boolean }
  | { phase: "failed"; fullscreen: boolean };

interface SpeechDemoProps {
  speech: Speech;
  style: SpeechStyle;
  disabled: boolean;
  hasMore?: boolean;
  sequence?: {
    index: number;
    sentences: PracticeSentence[];
    phase: PlaybackPhase;
    paused: boolean;
    togglePause(): void;
    onLookupChange(open: boolean): void;
    navigate(index: number): void;
    stop(): void;
    getWordDefinition(word: string, signal?: AbortSignal): Promise<string | null>;
  };
}

export function SpeechDemo({ speech, style, disabled, sequence, hasMore }: SpeechDemoProps) {
  const { t } = useLanguage();
  const { stopSpeaking } = useSpeechState();
  const dialog = useRef<HTMLDialogElement>(null);
  const resumeIndex = useRef(0);
  const resumeSpeech = useRef<(() => void) | null>(null);
  const request = useRef<AbortController | null>(null);
  const [state, setState] = useState<DemoState | null>(null);
  const [practising, setPractising] = useState(false);

  const [check, setCheck] = useState<{
    sentences: PracticeSentence[];
    style: SpeechStyle;
    found: boolean | null;
  } | null>(null);
  const sentences = sequence?.sentences;
  const checkingEnabled = !!sentences && !disabled && !state && !practising;
  const available = check?.style === style && check.sentences === sentences ? check.found : undefined;

  useEffect(() => {
    if (!checkingEnabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(() => {
      const text = hasMore ? undefined : sentences.map(line => line.english).join("\n");
      hasSpeechDemo(speech.userId, speech.id, style, signal, text).then(found => {
        if (!signal.aborted) setCheck({ sentences, style, found });
      }, () => {
        if (!signal.aborted) setCheck({ sentences, style, found: null });
      });
    }, 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [checkingEnabled, sentences, hasMore, speech.id, speech.userId, style]);

  useEffect(() => () => request.current?.abort(), []);

  const close = () => {
    resumeIndex.current = 0;
    resumeSpeech.current = null;
    request.current?.abort();
    dialog.current?.close();
    setState(null);
  };

  const start = async (mode: "play" | "fullscreen" | "force" = "play") => {
    const force = mode === "force";
    const fullscreen = mode === "fullscreen";
    if (force && !window.confirm(t("practice.demo.confirm"))) return;
    stopSpeaking();
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setCheck(null);
    setState({ phase: "preparing", stage: "loading", done: 0, total: 0 });
    if (!dialog.current?.open) dialog.current?.showModal();
    try {
      const result = await createSpeechDemo(speech.userId, speech.id, signal, (done, total, stage) => {
        if (!signal.aborted) setState({ phase: "preparing", done, total, stage });
      }, force, () => setState({ phase: "uploading" }), style);
      if (signal.aborted) return;
      const url = URL.createObjectURL(result.audio);
      signal.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true });
      setState({ phase: "ready", fullscreen, url, result });
    } catch (error) {
      if (signal.aborted) return;
      logger.error("Speech demo failed", error);
      setState({ phase: "failed", fullscreen });
    }
  };

  const retryUpload = async () => {
    if (state?.phase !== "ready" || !state.result.retryUpload) return;
    const signal = request.current?.signal;
    setState({ ...state, retrying: true });
    try {
      await state.result.retryUpload();
      if (!signal?.aborted) {
        setState({ ...state, result: { text: state.result.text, audio: state.result.audio, source: "saved" } });
      }
    } catch (error) {
      logger.warn("Speech demo upload failed", error);
      if (!signal?.aborted) setState(state);
    }
  };

  const line = sequence?.sentences[sequence.index];
  const stopSequence = () => {
    sequence?.stop();
    if (state?.phase === "ready") close();
  };
  const sentenceView = sequence && line ? (
    <SpeechPlaybackDialog open mode="sentence" onClose={stopSequence}
      onSwitch={() => {
        resumeIndex.current = sequence.index;
        sequence.stop();
        if (state?.phase === "ready" && resumeSpeech.current) {
          resumeSpeech.current();
        } else {
          void start("fullscreen");
        }
      }}
      tools={<CopySentenceButton fullscreen key={line.id} text={line.english} />}
      progress={
        <div className="flex min-h-11 items-center justify-between tabular-nums">
          <span>{sequence.index + 1} / {sequence.sentences.length}</span>
          {sequence.paused
            ? <span role="status" className="text-sm text-slate-300">{t("practice.sentence.paused")}</span>
            : <PlaybackStatus phase={sequence.phase} />}
        </div>
      }
      previous={{ label: t("practice.sentence.prev"), icon: <ChevronLeft size={30} />,
        disabled: sequence.index === 0, run: () => sequence.navigate(sequence.index - 1) }}
      main={{ label: t(sequence.paused ? "listening.speech.resume" : "listening.pause"), run: sequence.togglePause,
        icon: sequence.paused ? <Play size={30} fill="currentColor" /> : <Pause size={30} fill="currentColor" /> }}
      extraControl={(
        <button type="button" aria-label={t("practice.sentence.stopPlaying")} onClick={stopSequence}
          className="absolute right-0 grid size-11 place-items-center rounded-xl bg-white/10 hover:bg-white/20 sm:size-14">
          <Square size={24} fill="currentColor" />
        </button>
      )}
      next={{ label: t("practice.sentence.next"), icon: <ChevronRight size={30} />,
        disabled: sequence.index >= sequence.sentences.length - 1, run: () => sequence.navigate(sequence.index + 1) }}>
      <div key={line.id} lang="en">
        <ClickableWords text={line.english} getWordDefinition={sequence.getWordDefinition}
          playbackPaused={sequence.paused} onLookupChange={sequence.onLookupChange} />
      </div>
    </SpeechPlaybackDialog>
  ) : null;
  const preparing = state?.phase === "preparing";
  const title = speechDisplayTitle(speech);
  const filename = title.replace(/[<>:"/\\|?*]/g, " ").trim() || "English Speech";

  return (
    <section className="mt-2 flex flex-wrap items-center justify-between gap-1 border-t border-border-hairline pt-2">
      <div className="shrink-0">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <MicVocal size={18} className="text-muted-foreground" />
          {t("practice.demo.title")}
        </h2>
      </div>
      <div className="ml-auto flex shrink-0 justify-end gap-1">
        <SpeechActionButton
          icon={Play}
          label={t(available === true ? "practice.demo.playSaved"
            : available === false ? "practice.demo.generate"
            : checkingEnabled && available === undefined ? "practice.demo.loading" : "practice.demo.start")}
          position="top"
          className="btn-ghost text-base-content/75"
          disabled={disabled || !!state}
          onClick={() => start()}
        />
        <SpeechActionButton
          icon={Mic}
          label={t("practice.shadow.open")}
          position="top"
          className="btn-ghost text-base-content/75"
          disabled={disabled || !!state}
          onClick={() => {
            stopSpeaking();
            setPractising(true);
          }}
        />
        <SpeechActionButton
          icon={RefreshCw}
          label={t("practice.demo.force")}
          position="top"
          alignEnd
          className="btn-ghost text-base-content/75"
          disabled={disabled || !!state}
          onClick={() => start("force")}
        />
      </div>
      {state?.phase !== "ready" && sentenceView}
      {practising && (
        <Suspense fallback={(
          <div className="fixed inset-0 z-50 grid place-items-center bg-background">
            <span className="loading loading-spinner loading-lg" />
          </div>
        )}>
          <ShadowingPractice style={style} speech={speech} onClose={() => setPractising(false)} />
        </Suspense>
      )}
      <dialog
        ref={dialog}
        className="modal modal-bottom sm:modal-middle"
        aria-label={t("practice.demo.title")}
        onCancel={(event) => { event.preventDefault(); close(); }}
      >
        <div className="modal-box rounded-2xl border border-border-hairline bg-base-100 shadow-xl">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{t("practice.demo.title")}</h2>
            <button type="button" className="btn btn-circle btn-ghost size-11" onClick={close}
              aria-label={t("practice.sentence.close")}>
              <X size={20} />
            </button>
          </div>
          <p className="mb-4 break-words text-sm text-muted-foreground">{title}</p>
          <div className="mb-3 text-sm font-medium text-muted-foreground">{t(`practice.style.${style}`)}</div>
          {state?.phase === "uploading" && (
            <p role="status" className="flex items-center gap-2 text-sm">
              <span className="loading loading-bars loading-md text-muted-foreground" />
              {t("practice.demo.uploading")}
            </p>
          )}
          {preparing && (
            <>
              <p role="status" className="flex items-center gap-2 text-sm">
                <span className={state.stage === "generating" ? "loading loading-bars loading-md" : "loading loading-spinner loading-sm"} />
                {state.stage === "generating"
                  ? t("practice.demo.progress", { current: state.done + 1, total: state.total })
                  : t(`practice.demo.${state.stage}`)}
              </p>
              <progress className="progress progress-neutral mt-3 w-full"
                max={state.total || 1} value={state.total ? state.done : undefined} />
              <div className="modal-action">
                <button type="button" className="btn min-h-11" onClick={close}>
                  {t("practice.sentence.cancel")}
                </button>
              </div>
            </>
          )}
          {state?.phase === "failed" && (
            <>
              <p role="alert" className="text-error">{t("practice.demo.failed")}</p>
              <div className="modal-action">
                <button type="button" className="btn btn-neutral min-h-11" onClick={() => start(state.fullscreen ? "fullscreen" : "play")}>
                  {t("practice.demo.retry")}
                </button>
              </div>
            </>
          )}
          {state?.phase === "ready" && (
            <>
              <p role="status" className="mb-3 text-sm">
                {state.result.source === "local" ? t("practice.demo.local")
                  : state.result.source === "cloud" ? t("practice.demo.cloud")
                  : state.result.source === "saved" ? t("practice.demo.saved")
                  : t("practice.demo.unsaved")}
              </p>
              <SpeechDemoPlayer
                key={state.url}
                initialFullscreen={state.fullscreen}
                sentenceView={sentenceView}
                onSentences={sequence ? resume => {
                  resumeSpeech.current = resume;
                  sequence.navigate(Math.min(resumeIndex.current, sequence.sentences.length - 1));
                } : undefined}
                url={state.url}
                userId={speech.userId}
                script={state.result.text}
                recording={state.result.audio}
              />
              <div className="modal-action flex-wrap gap-2">
                {state.result.retryUpload && (
                  <button type="button" className="btn min-h-11" disabled={state.retrying} onClick={retryUpload}>
                    {state.retrying ? t("practice.demo.uploading") : t("practice.demo.retryUpload")}
                  </button>
                )}
                <Tooltip content={t("practice.demo.download")} position="left">
                  <a className="btn btn-neutral btn-square size-11" href={state.url}
                    download={`${filename}.mp3`} aria-label={t("practice.demo.download")}>
                    <Download size={20} aria-hidden />
                  </a>
                </Tooltip>
              </div>
            </>
          )}
        </div>
      </dialog>
    </section>
  );
}
