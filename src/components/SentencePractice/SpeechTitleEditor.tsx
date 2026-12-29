import { useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";
import type { Speech } from "../../types/sentencePractice";

interface SpeechTitleEditorProps {
  speech: Speech;
  onSave: (title: string) => Promise<void>;
  onError: () => void;
  onClose: () => void;
}

/** Edits the speech's own title. Key it by speech id so a draft never follows a version switch. */
export function SpeechTitleEditor({ speech, onSave, onError, onClose }: SpeechTitleEditorProps) {
  const { t } = useLanguage();
  const saved = speech.title?.trim() ?? "";
  const [draft, setDraft] = useState(saved);
  const [saving, setSaving] = useState(false);
  // Closing abandons the pending attempt, so its late result must not close a newer edit.
  const attempt = useRef(0);
  useEffect(() => () => { attempt.current += 1; }, []);

  const save = async () => {
    if (saving) return;
    const title = draft.trim();
    if (title === saved) return onClose();
    const current = ++attempt.current;
    setSaving(true);
    try {
      await onSave(title);
      if (current === attempt.current) onClose();
    } catch {
      onError();
      if (current === attempt.current) setSaving(false);
    }
  };

  return (
    <div className="flex min-w-0 items-center gap-1">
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
          if (event.key !== "Enter" && event.key !== "Escape") return;
          // Closing moves focus, and the same key press must not activate the new target.
          event.preventDefault();
          if (event.key === "Enter") void save();
          else onClose();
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
        onClick={onClose}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
