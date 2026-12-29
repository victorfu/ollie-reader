import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { SpeechMenuItem } from "./SpeechMenu";
import { useLanguage } from "../../hooks/useLanguage";
import { getFullSpeechText } from "../../services/sentencePracticeService";
import { generateTranslationText } from "../../services/translationClient";
import { DEFAULT_SPEECH_NAME, type Speech } from "../../types/sentencePractice";
import { logger } from "../../utils/logger";
import { speechDisplayTitle } from "../../utils/speechTitle";

function isEnglishTitle(value: string) {
  return /[a-z]/i.test(value) && !/[^\p{Script=Latin}\p{N}\p{P}\p{Zs}&+]/u.test(value);
}

async function englishTitle(name: string, signal: AbortSignal) {
  const fallback = "English Speech";
  const title = name.trim().replace(/\s+/g, " ");
  if (!title || title === DEFAULT_SPEECH_NAME) return fallback;
  if (isEnglishTitle(title)) return title;
  try {
    const result = await generateTranslationText("speech_title", title, signal);
    const translated = result.trim().replace(/^["“]|["”]$/g, "");
    if (translated.length <= 120 && isEnglishTitle(translated)) return translated;
  } catch (error) {
    signal.throwIfAborted();
    logger.warn("Could not translate speech title", error);
  }
  return fallback;
}

function localDate(now: Date) {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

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
  onDone?: () => void;
}

export function SpeechDownload({ speech, disabled, onError, onDone }: SpeechDownloadProps) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const handleDownload = async () => {
    const date = localDate(new Date());
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const text = await getFullSpeechText(speech.userId, speech.id);
      if (controller.signal.aborted) return;
      if (!text.trim()) return onError();
      const [title, { createSpeechPdf }] = await Promise.all([
        englishTitle(speechDisplayTitle(speech), controller.signal),
        import("../../utils/speechPdf"),
      ]);
      if (controller.signal.aborted) return;
      const pdf = await createSpeechPdf(title, text, date);
      if (!controller.signal.aborted) downloadPdf(`${title} - ${date}`, pdf);
    } catch (error) {
      if (controller.signal.aborted) return;
      logger.error("Failed to download speech", error);
      onError();
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        onDone?.();
      }
    }
  };

  return (
    <SpeechMenuItem
      icon={Download}
      label={t("practice.sentence.download")}
      disabled={disabled}
      busy={busy}
      onClick={handleDownload}
    />
  );
}
