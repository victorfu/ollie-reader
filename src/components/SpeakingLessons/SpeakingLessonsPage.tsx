import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FileUp, FolderUp, GraduationCap, ListChecks, Play, Plus, Search, Trash2 } from "lucide-react";
import { useSpeakingLessons } from "../../hooks/useSpeakingLessons";
import { useLessonUpload } from "../../hooks/useLessonUpload";
import { useCoverUrls } from "../../hooks/useCoverUrls";
import { useFileDrop } from "../../hooks/useFileDrop";
import { useLanguage } from "../../hooks/useLanguage";
import type { LessonCategory, SpeakingLesson } from "../../types/speakingLesson";
import type { MessageKey } from "../../i18n/translate";
import { isLessonMaterial } from "../../utils/oikidMaterialName";
import type { CloudFile } from "../../services/cloudPicker";
import { setAsideImported } from "../../services/importedMaterials";
import { deleteLesson } from "../../services/speakingLessonService";
import { logger } from "../../utils/logger";
import { CloudImport } from "../common/CloudImport";
import { ConfirmModal } from "../common/ConfirmModal";
import { T } from "../common/T";
import { LessonCard } from "./LessonCard";
import { UploadQueue } from "./UploadQueue";

type Filter = "all" | LessonCategory;

const PARALLEL_DELETES = 4;

/** Missing from React's input types. */
const FOLDER_PICKER = { webkitdirectory: "" };

/** A folder comes in no useful order, but OIKID names start with the class date. */
const newestFirst = (files: File[]) => [...files].sort((a, b) => b.name.localeCompare(a.name));

const FILTERS: { value: Filter; labelKey: MessageKey }[] = [
  { value: "all", labelKey: "speaking.filter.all" },
  { value: "regular", labelKey: "speaking.filter.lesson" },
  { value: "story", labelKey: "speaking.filter.story" },
  { value: "conversation", labelKey: "speaking.filter.conversation" },
  { value: "phonics", labelKey: "speaking.filter.phonics" },
  { value: "other", labelKey: "speaking.filter.other" },
];

export default function SpeakingLessonsPage() {
  const { t } = useLanguage();
  const { lessons, isLoading, error, refresh } = useSpeakingLessons();
  const { items, enqueue, retry, reprepare, resolveDifferent } = useLessonUpload();
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [skipped, setSkipped] = useState(0);
  const [imported, setImported] = useState(0);
  const [importError, setImportError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  // Reload once the whole queue has settled: every reload reads all lessons.
  const settled = items.filter((i) => i.state === "done" || i.state === "failed").length;
  const finished = settled === items.length ? settled : 0;
  useEffect(() => {
    if (finished > 0) void refresh();
  }, [finished, refresh]);

  const sorted = useMemo(
    () => [...lessons].sort((a, b) => b.latestClassDate.localeCompare(a.latestClassDate)),
    [lessons],
  );
  const hero = sorted.find((l) => l.status === "ready");
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sorted.filter(
      (l) =>
        (filter === "all" || l.category === filter) &&
        (!q || l.titleEn.toLowerCase().includes(q) || (l.titleZh ?? "").toLowerCase().includes(q)),
    );
  }, [sorted, filter, query]);

  const coverUrls = useCoverUrls(sorted.map((l) => l.coverPath));
  const coverOf = (l: SpeakingLesson) => (l.coverPath ? coverUrls[l.coverPath] : undefined);

  const handleRetry = (lesson: SpeakingLesson) => {
    const item = items.find((i) => i.lessonId === lesson.id && i.state === "failed");
    if (item) retry(item.fileName);
    else reprepare(lesson.id);
  };
  const isBusy = (lesson: SpeakingLesson) =>
    items.some(
      (i) => (i.lessonId === lesson.id || i.fileName === lesson.sourceFileName) && i.state !== "done" && i.state !== "failed",
    );

  // Null while browsing. Lessons hidden by a filter or search are never deleted.
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string> | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [failedCount, setFailedCount] = useState(0);
  const selectable = visible.filter((lesson) => !isBusy(lesson));
  const selected = selectable.filter(({ id }) => selectedIds?.has(id));
  const allSelected = selected.length > 0 && selected.length === selectable.length;
  const toggle = (id: string) => setSelectedIds((previous) => {
    const next = new Set(previous);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const deleteSelected = async () => {
    setDeleting(true);
    setFailedCount(0);
    const failed = new Set<string>();
    for (let i = 0; i < selected.length; i += PARALLEL_DELETES) {
      await Promise.all(selected.slice(i, i + PARALLEL_DELETES).map(({ id }) => deleteLesson(id).catch((e) => {
        logger.error("Lesson delete failed", e);
        failed.add(id);
      })));
    }
    await refresh();
    setDeleting(false);
    setFailedCount(failed.size);
    // What could not be deleted stays selected, ready to try again.
    setSelectedIds(failed.size ? failed : null);
    if (!failed.size) setConfirming(false);
  };

  const materialsIn = <F extends { name: string }>(picked: F[]): F[] => {
    const files = picked.filter((f) => isLessonMaterial(f.name));
    setImportError("");
    setImported(0);
    setSkipped(picked.length - files.length);
    return files;
  };
  const importFiles = (picked: File[]) => {
    const files = materialsIn(picked);
    if (files.length > 0) enqueue(files);
  };
  const chooseCloudFiles = async (picked: CloudFile[]) => {
    const { wanted, imported } = await setAsideImported(materialsIn(picked));
    setImported(imported);
    // Setting files aside may have added class dates.
    if (imported > 0) void refresh();
    return wanted;
  };
  const handleFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    importFiles(event.target.hasAttribute("webkitdirectory") ? newestFirst(picked) : picked);
    event.target.value = "";
  };
  const dragging = useFileDrop((files) => importFiles(newestFirst(files)), (e) => {
    logger.error("Dropped files could not be read", e);
    setImportError(t("speaking.drop.failed"));
  });

  const showHero = hero && !selectedIds && filter === "all" && !query.trim();

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight">
            <GraduationCap className="shrink-0" />
            <T k="speaking.title" />
          </h1>
          <p className="text-muted-foreground"><T k="speaking.subtitle" /></p>
        </div>
        <div className="flex shrink-0 gap-2">
          <CloudImport multiple iconOnly className="btn btn-outline btn-square size-11" onError={setImportError}
            choose={chooseCloudFiles} onFiles={enqueue} />
          <button type="button" onClick={() => folderInput.current?.click()} className="btn btn-outline btn-square size-11"
            title={t("speaking.import")} aria-label={t("speaking.import")}>
            <FolderUp size={20} aria-hidden />
          </button>
          <button type="button" onClick={() => fileInput.current?.click()} className="btn btn-primary btn-square size-11"
            title={t("speaking.add")} aria-label={t("speaking.add")}>
            <Plus size={20} aria-hidden />
          </button>
        </div>
        <input ref={fileInput} type="file" accept="application/pdf" multiple hidden onChange={handleFiles} />
        <input ref={folderInput} type="file" {...FOLDER_PICKER} multiple hidden onChange={handleFiles} />
      </header>

      {skipped > 0 && (
        <p role="status" className="text-sm text-muted-foreground"><T k="speaking.import.skipped" params={{ count: skipped }} /></p>
      )}
      {imported > 0 && (
        <p role="status" className="text-sm text-muted-foreground"><T k="speaking.import.imported" params={{ count: imported }} /></p>
      )}
      {importError && <p role="alert" className="text-sm text-error">{importError}</p>}
      <UploadQueue items={items} onResolve={resolveDifferent} />

      {showHero && (
        <section
          data-testid="hero"
          aria-label={t("speaking.hero.label")}
          className="flex items-center gap-4 rounded-[10px] border border-border-hairline bg-accent-tint p-4 shadow-sm"
        >
          {coverOf(hero) && (
            <img src={coverOf(hero)} alt="" className="hidden size-20 rounded-[8px] object-cover sm:block" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-accent"><T k="speaking.hero.label" /></p>
            <h2 className="truncate text-xl font-semibold">{hero.titleEn}</h2>
            {hero.titleZh && <p className="truncate text-sm text-muted-foreground">{hero.titleZh}</p>}
          </div>
          <Link to={`/speaking/${hero.id}/class`} className="btn btn-primary min-h-11 gap-2">
            <Play size={16} aria-hidden />
            <T k="speaking.hero.start" />
          </Link>
        </section>
      )}

      {lessons.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div role="group" aria-label={t("speaking.filter.label")} className="flex gap-1 overflow-x-auto rounded-[8px] bg-base-200 p-1">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={filter === f.value}
                onClick={() => setFilter(f.value)}
                className={`min-h-11 shrink-0 rounded-[6px] px-3 text-sm font-medium transition-colors ${
                  filter === f.value ? "bg-background shadow-sm" : "text-muted-foreground hover:bg-black/5"
                }`}
              >
                <T k={f.labelKey} />
              </button>
            ))}
          </div>
          <label className="relative block sm:w-64">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("speaking.search")}
              aria-label={t("speaking.search")}
              className="input input-bordered min-h-11 w-full pl-9"
            />
          </label>
        </div>
      )}

      {lessons.length > 0 && (
        <div className="flex min-h-11 items-center justify-between gap-3">
          <p role="status" data-testid="lesson-count" className="text-sm text-muted-foreground">
            {visible.length === lessons.length ? (
              <T k="speaking.count" params={{ total: lessons.length }} />
            ) : (
              <T k="speaking.count.filtered" params={{ count: visible.length, total: lessons.length }} />
            )}
          </p>
          {!selectedIds && (
            <button type="button" onClick={() => setSelectedIds(new Set())} className="btn btn-ghost btn-sm min-h-11 gap-2">
              <ListChecks size={16} aria-hidden />
              <T k="speaking.select" />
            </button>
          )}
        </div>
      )}

      {error && <p role="alert" className="text-sm text-error"><T k="speaking.loadFailed" /></p>}

      {isLoading ? (
        <p role="status" className="text-sm text-muted-foreground"><T k="speaking.loading" /></p>
      ) : lessons.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-border-hairline p-8 text-center">
          <h2 className="text-xl font-semibold"><T k="speaking.empty.title" /></h2>
          <p className="mt-2 text-muted-foreground"><T k="speaking.empty.body" /></p>
        </div>
      ) : visible.length === 0 ? (
        <p className="text-sm text-muted-foreground"><T k="speaking.noMatch" /></p>
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:gap-4">
          {visible.map((lesson) => (
            <LessonCard key={lesson.id} lesson={lesson} coverUrl={coverOf(lesson)} onRetry={handleRetry} busy={isBusy(lesson)}
              selection={selectedIds ? { checked: selectedIds.has(lesson.id) && !isBusy(lesson), onToggle: () => toggle(lesson.id) } : undefined} />
          ))}
        </div>
      )}

      {selectedIds && (
        <div role="toolbar" aria-label={t("speaking.select")}
          className="sticky bottom-4 z-20 mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-border-hairline bg-base-100 p-1.5 shadow-floating">
          <span role="status" className="px-3 text-sm font-medium tabular-nums">
            <T k="speaking.select.count" params={{ count: selected.length }} />
          </span>
          <button type="button" disabled={selectable.length === 0} className="btn btn-ghost btn-sm min-h-11"
            onClick={() => setSelectedIds(new Set(allSelected ? [] : selectable.map(({ id }) => id)))}>
            <T k={allSelected ? "speaking.select.none" : "speaking.select.all"} />
          </button>
          <button type="button" disabled={selected.length === 0} className="btn btn-error btn-sm min-h-11 gap-2"
            onClick={() => { setFailedCount(0); setConfirming(true); }}>
            <Trash2 size={16} aria-hidden />
            <T k="speaking.detail.deleteConfirm" />
          </button>
          <button type="button" className="btn btn-ghost btn-sm min-h-11" onClick={() => setSelectedIds(null)}>
            <T k="common.cancel" />
          </button>
        </div>
      )}

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-base-100/80 p-4">
          <p className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-accent bg-base-100 px-10 py-8 text-center text-lg font-semibold shadow-floating">
            <FileUp size={32} className="text-accent" aria-hidden />
            <T k="speaking.drop" />
          </p>
        </div>
      )}

      <ConfirmModal
        isOpen={confirming}
        title={<T k="speaking.select.deleteTitle" params={{ count: selected.length }} />}
        message={<T k="speaking.select.deleteBody" />}
        confirmText={<T k="speaking.detail.deleteConfirm" />}
        isLoading={deleting}
        errorMessage={failedCount ? t("speaking.select.deleteFailed", { count: failedCount }) : null}
        onConfirm={() => void deleteSelected()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
