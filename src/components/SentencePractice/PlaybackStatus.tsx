import { useLanguage } from "../../hooks/useLanguage";
import type { useSentencePlayback } from "../../hooks/useSentencePlayback";

export type PlaybackPhase = ReturnType<typeof useSentencePlayback>["phase"];

export function PlaybackStatus({ phase }: { phase: PlaybackPhase }) {
  const { t } = useLanguage();
  if (!phase) return null;
  if (phase === "failed") return <span role="alert" className="text-sm text-error">{t("practice.style.failed")}</span>;
  return (
    <span role="status" className={`flex items-center gap-2 text-sm font-medium text-primary ${phase === "loading" ? "motion-safe:animate-[speech-status_150ms_step-end]" : ""}`}>
      <span aria-hidden className={phase === "playing" ? "loading loading-bars loading-sm motion-reduce:hidden" : "loading loading-spinner loading-sm motion-reduce:hidden"} />
      {t(`practice.style.${phase}`)}
    </span>
  );
}
