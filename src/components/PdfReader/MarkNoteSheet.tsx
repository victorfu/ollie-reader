import { useState } from "react";
import { useLanguage } from "../../hooks/useLanguage";
import type { BookMark } from "../../types/bookMark";
import { BookSheet } from "../Vocabulary/BookSheet";

/** Edits the note of a highlight. Closing it in any way keeps what was written. */
export function MarkNoteSheet({ mark, onSave, onClose }: {
  mark: BookMark;
  onSave: (mark: BookMark) => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const [note, setNote] = useState(mark.note);
  const title = t("reader.marks.note");
  const close = () => {
    if (note.trim() !== mark.note) onSave({ ...mark, note: note.trim() });
    onClose();
  };
  return (
    <BookSheet label={title} onClose={close}
      navigation={<h2 className="px-2 text-lg font-semibold tracking-tight">{title}</h2>}>
      <blockquote lang="en" className="mb-3 line-clamp-4 border-l-2 border-accent pl-3 text-sm text-muted-foreground [overflow-wrap:anywhere]">
        {mark.text}
      </blockquote>
      <textarea autoFocus value={note} maxLength={5000} rows={5} onChange={(event) => setNote(event.target.value)}
        aria-label={title} placeholder={t("reader.marks.notePlaceholder")} className="textarea w-full text-base" />
      <div className="mt-3 flex justify-end">
        <button type="button" className="btn btn-primary min-h-11" onClick={close}>{t("reader.marks.noteDone")}</button>
      </div>
    </BookSheet>
  );
}
