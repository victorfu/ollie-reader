import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { GraduationCap } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";
import { useLessonUpload } from "../../hooks/useLessonUpload";
import type { ToastItem } from "../../hooks/useToastQueue";
import { isLessonMaterial } from "../../utils/oikidMaterialName";

interface SaveToSpeakingButtonProps {
  file: File;
  onNotify: (message: string, type: ToastItem["type"], duration?: number) => void;
}

const buttonClass = "btn btn-ghost btn-sm gap-1.5 pointer-coarse:min-h-11";

/** Saves the open PDF as a speaking lesson. The upload carries on if the reader is left. */
export function SaveToSpeakingButton({ file, onNotify }: SaveToSpeakingButtonProps) {
  const { t } = useLanguage();
  const { items, enqueue } = useLessonUpload();
  // Compared by identity: another PDF may have the same name.
  const [submitted, setSubmitted] = useState<File | null>(null);
  const reported = useRef(new Map<string, string>());

  useEffect(() => {
    for (const { fileName, state, existing, error } of items) {
      if (reported.current.get(fileName) === state) continue;
      reported.current.set(fileName, state);
      if (state === "done") {
        onNotify(t(existing ? "reader.speaking.existing" : "reader.speaking.saved", { file: fileName }),
          existing ? "info" : "success");
      } else if (state === "failed") {
        onNotify(t("reader.speaking.failed", { file: fileName, reason: error ?? "" }), "error", 6000);
      }
    }
  }, [items, onNotify, t]);

  const item = submitted === file ? items.find(({ fileName }) => fileName === file.name) : undefined;

  if (item?.state === "done" && item.lessonId) {
    return (
      <Link to={`/speaking/${item.lessonId}`} className={`${buttonClass} text-accent`}>
        <GraduationCap size={16} aria-hidden />
        {t("reader.speaking.open")}
      </Link>
    );
  }

  const busy = !!item && item.state !== "failed" && item.state !== "done";
  const save = () => {
    // OIKID review sheets share their lesson's name, so they cannot be lessons of their own.
    if (!isLessonMaterial(file.name)) return onNotify(t("reader.speaking.reviewSheet"), "info", 6000);
    setSubmitted(file);
    enqueue([file]);
  };

  return (
    <button type="button" className={buttonClass} disabled={busy} onClick={save}>
      {busy
        ? <span className="loading loading-spinner loading-xs" aria-hidden />
        : <GraduationCap size={16} aria-hidden />}
      <span aria-live="polite">{t(busy ? `speaking.queue.${item.state}` : "reader.speaking.save")}</span>
    </button>
  );
}
