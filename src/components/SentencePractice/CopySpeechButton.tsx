import { Copy } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useLanguage } from "../../hooks/useLanguage";
import { getFullSpeechText } from "../../services/sentencePracticeService";
import { DEFAULT_SPEECH_NAME, type PracticeSentence, type Speech } from "../../types/sentencePractice";
import { speechDisplayTitle } from "../../utils/speechTitle";
import { SpeechMenuItem } from "./SpeechMenu";

interface Props {
  speech: Speech;
  sentences: PracticeSentence[];
  hasMore: boolean;
  onResult(success: boolean): void;
}

export function CopySpeechButton({ speech, sentences, hasMore, onResult }: Props) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => request.current?.abort(), [speech.userId, speech.id]);

  async function copy() {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const text = hasMore
        ? await getFullSpeechText(speech.userId, speech.id)
        : sentences.map(line => line.english).join("\n");
      if (controller.signal.aborted) return;
      const title = speechDisplayTitle(speech);
      // The placeholder name of an unnamed speech is not part of the script.
      await navigator.clipboard.writeText(title === DEFAULT_SPEECH_NAME ? text : `${title}\n\n${text}`);
      if (!controller.signal.aborted) onResult(true);
    } catch {
      if (!controller.signal.aborted) onResult(false);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <SpeechMenuItem icon={Copy}
      label={t("practice.sentence.copyAll")} busy={busy} onClick={copy} />
  );
}
