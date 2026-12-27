import { useEffect, useRef, useState } from "react";
import { Check, Pencil, X } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";
import type { Speech } from "../../types/sentencePractice";
import { speechDisplayTitle } from "../../utils/speechTitle";
import { CopySentenceButton } from "./CopySentenceButton";

interface SpeechTitleProps {
  speech: Speech;
  onSave: (title: string) => Promise<void>;
  onError: () => void;
}

/** The speech's own title. Key it by speech id so a draft never follows a version switch. */
export function SpeechTitle({ speech, onSave, onError }: SpeechTitleProps) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const saved = speech.title?.trim() ?? "";
  const editButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  // Cancelling abandons the pending attempt, so its late result must not touch a newer edit.
  const attempt = useRef(0);

  const editing = draft !== null;
  useEffect(() => {
    if (editing || !returnFocus.current) return;
    returnFocus.current = false;
    editButton.current?.focus();
  }, [editing]);

  const close = () => {
    attempt.current += 1;
    returnFocus.current = true;
    setSaving(false);
    setDraft(null);
  };

  const save = async () => {
    if (draft === null || saving) return;
    const title = draft.trim();
    if (title === saved) return close();
    const current = ++attempt.current;
    setSaving(true);
    try {
      await onSave(title);
      if (current === attempt.current) close();
    } catch {
      onError();
      if (current === attempt.current) setSaving(false);
    }
  };

  if (draft === null) {
    const title = speechDisplayTitle(speech);
    return (
      <div className="flex min-w-0 items-start">
        <h2 className="min-w-0 py-2 text-lg leading-7 font-semibold tracking-tight [overflow-wrap:anywhere]">
          {title}
        </h2>
        <button
          ref={editButton}
          type="button"
          className="btn btn-circle btn-ghost size-11 shrink-0"
          title={t(saved ? "practice.speech.editTitle" : "practice.speech.setTitle")}
          aria-label={t(saved ? "practice.speech.editTitle" : "practice.speech.setTitle")}
          onClick={() => setDraft(saved)}
        >
          <Pencil className="h-4 w-4" />
        </button>
        <div className="flex size-11 shrink-0 items-center justify-center">
          <CopySentenceButton
            text={title}
            labelKey="practice.speech.copyTitle"
            copiedKey="practice.speech.titleCopied"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <input
        autoFocus
        type="text"
        value={draft}
        maxLength={200}
        readOnly={saving}
        aria-label={t("practice.speech.titleLabel")}
        placeholder={speech.name}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          // Safari may end composition before the confirming keydown.
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          if (event.key === "Enter") void save();
          if (event.key === "Escape") close();
        }}
        className="input input-bordered min-h-11 min-w-0 flex-1"
      />
      <button
        type="button"
        className="btn btn-circle btn-ghost size-11 shrink-0"
        title={t("practice.speech.confirm")}
        aria-label={t("practice.speech.confirm")}
        disabled={saving}
        onClick={() => void save()}
      >
        {saving ? <span className="loading loading-spinner loading-sm" /> : <Check className="h-4 w-4" />}
      </button>
      <button
        type="button"
        className="btn btn-circle btn-ghost size-11 shrink-0"
        title={t("practice.speech.cancel")}
        aria-label={t("practice.speech.cancel")}
        onClick={close}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
