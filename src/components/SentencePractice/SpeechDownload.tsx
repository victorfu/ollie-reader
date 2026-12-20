import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";
import { getFullSpeechText } from "../../services/sentencePracticeService";
import type { Speech } from "../../types/sentencePractice";
import { logger } from "../../utils/logger";

function downloadPdf(name: string, pdf: Blob) {
  const filename = name.replace(/[<>:"/\\|?*]/g, "_").trim() || "speech";
  const link = document.createElement("a");
  link.download = `${filename}.pdf`;
  link.href = URL.createObjectURL(pdf);
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Give the browser time to start reading the blob.
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
}

interface SpeechDownloadProps {
  speech: Speech;
  disabled: boolean;
  onError: () => void;
}

export function SpeechDownload({ speech, disabled, onError }: SpeechDownloadProps) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const handleDownload = async () => {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const text = await getFullSpeechText(speech.userId, speech.id);
      if (controller.signal.aborted) return;
      if (!text.trim()) return onError();
      const { createSpeechPdf } = await import("../../utils/speechPdf");
      const pdf = await createSpeechPdf(speech.name, text);
      if (!controller.signal.aborted) downloadPdf(speech.name, pdf);
    } catch (error) {
      if (controller.signal.aborted) return;
      logger.error("Failed to download speech", error);
      onError();
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  return (
    <button
      type="button"
      className="btn btn-sm btn-outline btn-secondary min-h-11 sm:min-h-8"
      disabled={disabled || busy}
      aria-busy={busy}
      onClick={handleDownload}
    >
      {busy ? <span className="loading loading-spinner loading-xs" /> : <Download size={16} />}
      {t("practice.sentence.download")}
    </button>
  );
}
