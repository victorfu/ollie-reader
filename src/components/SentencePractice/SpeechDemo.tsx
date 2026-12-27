import { Suspense, useEffect, useRef, useState } from "react";
import { CarFront, Download, Mic, MicVocal, Play, RefreshCw, X } from "lucide-react";
import { SpeechActionButton } from "./SpeechActionButton";
import { Tooltip } from "../common/Tooltip";
import { useLanguage } from "../../hooks/useLanguage";
import { useSpeechState } from "../../hooks/useSpeechState";
import { createSpeechDemo, type DemoResult } from "../../services/speechDemo";
import type { Speech } from "../../types/sentencePractice";
import { SpeechDemoPlayer } from "./SpeechDemoPlayer";
import { lazyWithReload } from "../../utils/lazyWithReload";
import { logger } from "../../utils/logger";
import { speechDisplayTitle } from "../../utils/speechTitle";

const ShadowingPractice = lazyWithReload(() => import("./ShadowingPractice"));

type DemoState =
  | { phase: "preparing"; done: number; total: number }
  | { phase: "uploading" }
  | { phase: "ready"; carMode: boolean; url: string; result: DemoResult; retrying?: boolean }
  | { phase: "failed"; carMode: boolean };

export function SpeechDemo({ speech, disabled }: { speech: Speech; disabled: boolean }) {
  const { t } = useLanguage();
  const { stopSpeaking } = useSpeechState();
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [state, setState] = useState<DemoState | null>(null);
  const [practising, setPractising] = useState(false);

  useEffect(() => () => request.current?.abort(), []);

  const close = () => {
    request.current?.abort();
    dialog.current?.close();
    setState(null);
  };

  const start = async (mode: "play" | "car" | "force" = "play") => {
    const force = mode === "force";
    const carMode = mode === "car";
    if (force && !window.confirm(t("practice.demo.confirm"))) return;
    stopSpeaking();
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setState({ phase: "preparing", done: 0, total: 0 });
    if (!dialog.current?.open) dialog.current?.showModal();
    try {
      const result = await createSpeechDemo(speech.userId, speech.id, signal, (done, total) => {
        setState({ phase: "preparing", done, total });
      }, force, () => setState({ phase: "uploading" }));
      if (signal.aborted) return;
      const url = URL.createObjectURL(result.audio);
      signal.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true });
      setState({ phase: "ready", carMode, url, result });
    } catch (error) {
      if (signal.aborted) return;
      logger.error("Speech demo failed", error);
      setState({ phase: "failed", carMode });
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

  const preparing = state?.phase === "preparing";
  const title = speechDisplayTitle(speech);
  const filename = title.replace(/[<>:"/\\|?*]/g, " ").trim() || "English Speech";

  return (
    <section className="mt-4 flex flex-col gap-3 border-t border-border-hairline pt-4 lg:flex-row lg:items-center">
      <div className="min-w-0 flex-1">
        <h2 className="flex items-center gap-2 font-semibold">
          <MicVocal size={18} className="text-primary" />
          {t("practice.demo.title")}
        </h2>
      </div>
      <div className="flex shrink-0 justify-end gap-2">
        <SpeechActionButton
          icon={Play}
          label={t("practice.demo.start")}
          position="top"
          className="btn-primary"
          disabled={disabled || !!state}
          onClick={() => start()}
        />
        <SpeechActionButton
          icon={CarFront}
          label={t("practice.demo.car")}
          position="top"
          className="btn-outline btn-primary"
          disabled={disabled || !!state}
          onClick={() => start("car")}
        />
        <SpeechActionButton
          icon={Mic}
          label={t("practice.shadow.open")}
          position="top"
          className="btn-outline btn-primary"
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
          className="btn-outline"
          disabled={disabled || !!state}
          onClick={() => start("force")}
        />
      </div>
      {practising && (
        <Suspense fallback={(
          <div className="fixed inset-0 z-50 grid place-items-center bg-background">
            <span className="loading loading-spinner loading-lg" />
          </div>
        )}>
          <ShadowingPractice speech={speech} onClose={() => setPractising(false)} />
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
          {state?.phase === "uploading" && (
            <p role="status" className="flex items-center gap-2 text-sm">
              <span className="loading loading-spinner loading-sm" />
              {t("practice.demo.uploading")}
            </p>
          )}
          {preparing && (
            <>
              <p role="status" className="flex items-center gap-2 text-sm">
                <span className="loading loading-spinner loading-sm" />
                {!state.total ? t("practice.demo.loading")
                  : state.done === state.total ? t("practice.demo.encoding")
                  : t("practice.demo.progress", { current: state.done + 1, total: state.total })}
              </p>
              <progress className="progress progress-primary mt-3 w-full"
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
                <button type="button" className="btn btn-primary min-h-11" onClick={() => start(state.carMode ? "car" : "play")}>
                  {t("practice.demo.retry")}
                </button>
              </div>
            </>
          )}
          {state?.phase === "ready" && (
            <>
              <p role="status" className="mb-3 text-sm">
                {state.result.source === "cloud" ? t("practice.demo.cloud")
                  : state.result.source === "saved" ? t("practice.demo.saved")
                  : t("practice.demo.unsaved")}
              </p>
              <SpeechDemoPlayer
                key={state.url}
                initialCarMode={state.carMode}
                url={state.url}
                userId={speech.userId}
                title={title}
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
                  <a className="btn btn-primary btn-square size-11" href={state.url}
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
