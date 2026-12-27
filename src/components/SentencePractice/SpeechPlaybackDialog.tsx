import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";

interface Action {
  label: string;
  icon: ReactNode;
  run(): void;
  disabled?: boolean;
}

interface Props {
  open: boolean;
  mode: "sentence" | "speech";
  onSwitch?: () => void;
  onClose: () => void;
  tools: ReactNode;
  children: ReactNode;
  progress: ReactNode;
  previous: Action;
  main: Action;
  next: Action;
  extraControl?: ReactNode;
}

export function SpeechPlaybackDialog({ open, mode, onSwitch, onClose, tools, children, progress, previous, main, next, extraControl }: Props) {
  const { t } = useLanguage();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} data-theme="olliedark" aria-label={t("practice.playback.title")}
      onCancel={event => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-slate-950 p-0 text-white">
      {open && (
        <div className="flex h-full min-h-0 flex-col gap-1 p-3 pb-[max(.75rem,env(safe-area-inset-bottom))] sm:px-6">
          <header className="flex shrink-0 items-center gap-2">
            {onSwitch && (
              <div role="group" aria-label={t("practice.playback.title")} className="flex rounded-xl bg-white/10 p-1">
                {(["sentence", "speech"] as const).map(value => (
                  <button key={value} type="button" aria-pressed={mode === value}
                    className="min-h-11 min-w-0 rounded-lg px-2 text-sm font-medium aria-pressed:bg-white aria-pressed:text-slate-950 sm:px-4"
                    onClick={mode === value ? undefined : onSwitch}>
                    {t(`practice.playback.${value}`)}
                  </button>
                ))}
              </div>
            )}
            <div className="ml-auto">{tools}</div>
            <button type="button" aria-label={t("practice.sentence.close")}
              className="grid size-12 shrink-0 place-items-center rounded-xl bg-white/10" onClick={onClose}>
              <X size={26} />
            </button>
          </header>
          <div key={mode} data-playback-content className="grid min-h-0 flex-1 items-center overflow-y-auto text-center text-[clamp(1.5rem,min(5vw,10dvh),4.5rem)] font-semibold leading-snug [overflow-wrap:anywhere]">
            {children}
          </div>
          <footer className="shrink-0">
            {progress}
            <div className="relative flex items-center justify-center gap-2 sm:gap-5">
              {[previous, main, next].map(action => (
                <button key={action === main ? "main" : action.label} type="button"
                  className={action === main ? playButton : skipButton}
                  aria-label={action.label} disabled={action.disabled} onClick={action.run}>
                  {action.icon}
                </button>
              ))}
              {extraControl}
            </div>
          </footer>
        </div>
      )}
    </dialog>
  );
}

const skipButton = "flex min-h-14 min-w-14 items-center justify-center gap-1 rounded-xl bg-white/10 enabled:hover:bg-white/20 disabled:opacity-30 sm:w-24";
const playButton = "grid min-h-14 min-w-16 place-items-center rounded-xl bg-yellow-300 text-slate-950 sm:w-32";
