import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { GraduationCap, Save } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";
import { useLessonUpload } from "../../hooks/useLessonUpload";
import type { ToastItem } from "../../hooks/useToastQueue";
import { Tooltip } from "../common/Tooltip";
import { isLessonMaterial } from "../../utils/oikidMaterialName";

interface SaveToSpeakingButtonProps {
  file: File;
  /** Set when the PDF was opened from this lesson. */
  lessonId?: string;
  onNotify: (message: string, type: ToastItem["type"], duration?: number) => void;
}

const buttonClass = "btn btn-ghost btn-sm btn-square pointer-coarse:size-11";

/** Saves the open PDF to the bookshelf, which is the list of speaking lessons. The upload carries on if the reader is left. */
export function SaveToSpeakingButton({ file, lessonId, onNotify }: SaveToSpeakingButtonProps) {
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

  const savedAs = lessonId ?? (item?.state === "done" ? item.lessonId : undefined);
  if (savedAs) {
    return (
      <Tooltip content={t("reader.speaking.open")} position="bottom">
        <Link to={`/speaking/${savedAs}`} className={`${buttonClass} bg-accent-tint text-accent`}
          aria-label={t("reader.speaking.open")}>
          <GraduationCap size={18} aria-hidden />
        </Link>
      </Tooltip>
    );
  }

  const busy = !!item && item.state !== "failed" && item.state !== "done";
  const save = () => {
    // OIKID review sheets share their lesson's name, so they cannot be lessons of their own.
    if (!isLessonMaterial(file.name)) return onNotify(t("reader.speaking.reviewSheet"), "info", 6000);
    setSubmitted(file);
    // Another PDF of this name is no reason to lose either one.
    enqueue([file], "copy");
  };

  const label = t(busy ? `speaking.queue.${item.state}` : "reader.speaking.save");
  return (
    <Tooltip content={label} position="bottom">
      <button type="button" className={buttonClass} disabled={busy} onClick={save} aria-label={label}>
        {busy
          ? <span className="loading loading-spinner loading-xs" aria-hidden />
          : <Save size={18} aria-hidden />}
      </button>
      <span role="status" className="sr-only">{busy && label}</span>
    </Tooltip>
  );
}
