import { useEffect, useRef, useState } from "react";
import { Download, MicVocal, Play, X } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";
import { useSpeechState } from "../../hooks/useSpeechState";
import { createSpeechDemo } from "../../services/speechDemo";
import type { Speech } from "../../types/sentencePractice";
import { logger } from "../../utils/logger";

type DemoState =
  | { phase: "preparing"; done: number; total: number }
  | { phase: "ready"; url: string }
  | { phase: "failed" };

export function SpeechDemo({ speech, disabled }: { speech: Speech; disabled: boolean }) {
  const { t } = useLanguage();
  const { stopSpeaking } = useSpeechState();
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLAudioElement>(null);
  const request = useRef<AbortController | null>(null);
  const [state, setState] = useState<DemoState | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  const close = () => {
    player.current?.pause();
    request.current?.abort();
    dialog.current?.close();
    setState(null);
  };

  const start = async () => {
    stopSpeaking();
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setState({ phase: "preparing", done: 0, total: 0 });
    dialog.current?.showModal();
    try {
      const mp3 = await createSpeechDemo(speech.userId, speech.id, signal, (done, total) => {
        setState({ phase: "preparing", done, total });
      });
      if (signal.aborted) return;
      const url = URL.createObjectURL(mp3);
      signal.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true });
      setState({ phase: "ready", url });
    } catch (error) {
      if (signal.aborted) return;
      logger.error("Speech demo failed", error);
      setState({ phase: "failed" });
    }
  };

  const preparing = state?.phase === "preparing";
  const filename = speech.name.replace(/[<>:"/\\|?*]/g, " ").trim() || "English Speech";

  return (
    <section className="mt-4 flex flex-col gap-3 border-t border-border-hairline pt-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <h2 className="flex items-center gap-2 font-semibold">
          <MicVocal size={18} className="text-primary" />
          {t("practice.demo.title")}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("practice.demo.style")}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t("practice.demo.notice")}</p>
      </div>
      <button
        type="button"
        className="btn btn-primary min-h-11 shrink-0"
        disabled={disabled || !!state}
        onClick={start}
      >
        <Play size={16} /> {t("practice.demo.start")}
      </button>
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
          <p className="mb-4 break-words text-sm text-muted-foreground">{speech.name}</p>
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
                <button type="button" className="btn btn-primary min-h-11" onClick={start}>
                  {t("practice.demo.retry")}
                </button>
              </div>
            </>
          )}
          {state?.phase === "ready" && (
            <>
              <audio ref={player} controls autoPlay src={state.url} className="w-full" />
              <div className="modal-action">
                <a className="btn btn-primary min-h-11" href={state.url} download={`${filename}.mp3`}>
                  <Download size={16} /> {t("practice.demo.download")}
                </a>
              </div>
            </>
          )}
        </div>
      </dialog>
    </section>
  );
}
