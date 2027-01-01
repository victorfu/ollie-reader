import { useEffect, useRef, useState, type ReactNode } from "react";
import { FileText, LibraryBig, Search, Trash2 } from "lucide-react";
import { useCoverUrls } from "../../hooks/useCoverUrls";
import { useLanguage } from "../../hooks/useLanguage";
import { openLessonPdf } from "../../services/lessonBook";
import { deletePdfFile, listPdfFiles, openPdfFile, type PdfFile } from "../../services/pdfFileService";
import { listLessons } from "../../services/speakingLessonService";
import type { SpeakingLesson } from "../../types/speakingLesson";
import { logger } from "../../utils/logger";
import { BookSheet } from "../Vocabulary/BookSheet";
import { ConfirmModal } from "./ConfirmModal";
import { Tooltip } from "./Tooltip";

interface BookshelfPickerProps {
  className: string;
  /** Names the button in a tooltip instead of beside the icon. */
  iconOnly?: boolean;
  onPick: (file: File, lessonId?: string) => void;
}

/** Button and dialog for choosing a speaking lesson's material or another uploaded PDF. */
export function BookshelfPicker({ className, iconOnly, onPick }: BookshelfPickerProps) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const button = (
    <button type="button" className={className} onClick={() => setOpen(true)}
      aria-label={iconOnly ? t("shelf.title") : undefined}>
      <LibraryBig size={iconOnly ? 18 : 16} aria-hidden />
      {!iconOnly && t("shelf.title")}
    </button>
  );
  return (
    <>
      {iconOnly ? <Tooltip content={t("shelf.title")} position="bottom">{button}</Tooltip> : button}
      {open && <BookshelfDialog onClose={() => setOpen(false)} onPick={onPick} />}
    </>
  );
}

const rowClass = "flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-base-200 focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60";

function BookshelfDialog({ onClose, onPick }: {
  onClose: () => void;
  onPick: BookshelfPickerProps["onPick"];
}) {
  const { t, language } = useLanguage();
  const [shelf, setShelf] = useState<{ lessons: SpeakingLesson[]; files: PdfFile[] } | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<"shelf.loadFailed" | "shelf.openFailed" | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<PdfFile | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const closing = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    closing.current = controller;
    Promise.all([listLessons(), listPdfFiles()]).then(([lessons, files]) => {
      if (controller.signal.aborted) return;
      const originals = new Set(lessons.map(({ pdfFileId }) => pdfFileId));
      setShelf({
        lessons: lessons.filter(({ pagePaths }) => pagePaths.length > 0),
        files: files.filter(({ id }) => !originals.has(id)),
      });
    }, (cause) => {
      logger.error("Failed to load the bookshelf", cause);
      if (!controller.signal.aborted) setError("shelf.loadFailed");
    });
    return () => controller.abort();
  }, []);

  const pick = async (id: string, load: (signal: AbortSignal) => Promise<File>, lessonId?: string) => {
    const { signal } = closing.current!;
    setOpening(id);
    setError(null);
    try {
      const pdf = await load(signal);
      if (signal.aborted) return;
      onPick(pdf, lessonId);
      onClose();
    } catch (cause) {
      if (signal.aborted) return;
      logger.error("Failed to open a book", cause);
      setError("shelf.openFailed");
      setOpening(null);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setIsDeleting(true);
    setDeleteFailed(false);
    try {
      await deletePdfFile(deleting.id);
      setShelf((current) => current && { ...current, files: current.files.filter(({ id }) => id !== deleting.id) });
      setDeleting(null);
    } catch (cause) {
      logger.error("Failed to delete PDF file", cause);
      setDeleteFailed(true);
    } finally {
      setIsDeleting(false);
    }
  };

  const wanted = query.trim().toLowerCase();
  const matches = (...names: (string | undefined)[]) => names.some((name) => name?.toLowerCase().includes(wanted));
  const lessons = shelf?.lessons.filter((lesson) => matches(lesson.titleEn, lesson.titleZh)) ?? [];
  const files = shelf?.files.filter((file) => matches(file.name)) ?? [];
  const covers = useCoverUrls(shelf?.lessons.map(({ coverPath }) => coverPath) ?? []);
  const isEmpty = shelf && shelf.lessons.length + shelf.files.length === 0;
  const spinner = <span className="loading loading-spinner loading-sm" aria-hidden />;
  const section = (label: string, rows: ReactNode) => (
    <section className="mb-4">
      <h3 className="mb-1 px-3 text-xs font-semibold text-muted-foreground">{label}</h3>
      <ul className="space-y-1">{rows}</ul>
    </section>
  );

  return (
    <>
      <BookSheet label={t("shelf.title")} onClose={onClose}
        navigation={<h2 className="px-2 text-lg font-semibold tracking-tight">{t("shelf.title")}</h2>}>
        {error && <p role="alert" className="mb-3 text-sm text-error">{t(error)}</p>}
        {!shelf && !error && (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">{spinner}{t("shelf.loading")}</p>
        )}
        {isEmpty && <p className="text-sm text-muted-foreground">{t("shelf.empty")}</p>}
        {shelf && !isEmpty && (
          <label className="input mb-4 h-11 w-full">
            <Search size={16} className="text-muted-foreground" aria-hidden />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
              placeholder={t("shelf.search")} aria-label={t("shelf.search")} />
          </label>
        )}
        {shelf && !isEmpty && lessons.length + files.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("shelf.noMatch")}</p>
        )}
        {lessons.length > 0 && section(t("shelf.lessons"), lessons.map((lesson) => {
          const cover = lesson.coverPath && covers[lesson.coverPath];
          return (
            <li key={lesson.id} className="flex">
              <button type="button" disabled={!!opening} className={rowClass}
                onClick={() => void pick(lesson.id, (signal) => openLessonPdf(lesson, signal), lesson.id)}>
                <span className="grid h-12 w-20 shrink-0 place-items-center overflow-hidden rounded-md bg-base-200">
                  {opening === lesson.id ? spinner
                    : cover ? <img src={cover} alt="" loading="lazy" className="size-full object-cover" /> : null}
                </span>
                <span className="min-w-0">
                  <span className="line-clamp-2 text-sm font-medium [overflow-wrap:anywhere]">{lesson.titleEn}</span>
                  <span className="line-clamp-1 text-xs text-muted-foreground">
                    {lesson.titleZh && `${lesson.titleZh} · `}{t("shelf.pages", { count: lesson.pageCount })}
                  </span>
                </span>
              </button>
            </li>
          );
        }))}
        {files.length > 0 && section(t("shelf.files"), files.map((file) => (
          <li key={file.id} className="flex items-center gap-1">
            <button type="button" disabled={!!opening} className={rowClass}
              onClick={() => void pick(file.id, () => openPdfFile(file))}>
              {opening === file.id ? spinner : <FileText size={20} className="shrink-0 text-accent" aria-hidden />}
              <span className="min-w-0">
                <span className="line-clamp-2 text-sm font-medium [overflow-wrap:anywhere]">{file.name}</span>
                <span className="text-xs text-muted-foreground">
                  {file.usedAt.toLocaleDateString(language === "en" ? "en-US" : "zh-TW")} · {(file.size / 1024 / 1024).toFixed(1)} MB
                </span>
              </span>
            </button>
            <button type="button" className="btn btn-ghost btn-square size-11 text-error"
              disabled={!!opening} aria-label={t("shelf.delete", { file: file.name })}
              onClick={() => { setDeleteFailed(false); setDeleting(file); }}>
              <Trash2 size={18} aria-hidden />
            </button>
          </li>
        )))}
      </BookSheet>
      {deleting && (
        <ConfirmModal isOpen title={t("shelf.deleteTitle")}
          message={t("shelf.deleteMessage", { file: deleting.name })}
          isLoading={isDeleting} errorMessage={deleteFailed ? t("shelf.deleteFailed") : null}
          onConfirm={() => void remove()} onCancel={() => setDeleting(null)} />
      )}
    </>
  );
}
