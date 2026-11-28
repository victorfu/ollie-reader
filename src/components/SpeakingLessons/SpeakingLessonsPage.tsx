import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { GraduationCap, Play, Plus, Search } from "lucide-react";
import { useSpeakingLessons } from "../../hooks/useSpeakingLessons";
import { useLessonUpload } from "../../hooks/useLessonUpload";
import { useCoverUrls } from "../../hooks/useCoverUrls";
import { useLanguage } from "../../hooks/useLanguage";
import type { LessonCategory, SpeakingLesson } from "../../types/speakingLesson";
import type { MessageKey } from "../../i18n/translate";
import { T } from "../common/T";
import { LessonCard } from "./LessonCard";
import { UploadQueue } from "./UploadQueue";

type Filter = "all" | LessonCategory;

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
  const { items, enqueue, retry, reprepare } = useLessonUpload();
  const fileInput = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  // Reload the list whenever an upload settles (done or failed).
  const settled = items.filter((i) => i.state === "done" || i.state === "failed").length;
  useEffect(() => {
    if (settled > 0) void refresh();
  }, [settled, refresh]);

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

  const handleFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length > 0) enqueue(files);
    event.target.value = "";
  };

  const showHero = hero && filter === "all" && !query.trim();

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight">
            <GraduationCap className="shrink-0" />
            <T k="speaking.title" />
          </h1>
          <p className="text-muted-foreground"><T k="speaking.subtitle" /></p>
        </div>
        <button type="button" onClick={() => fileInput.current?.click()} className="btn btn-primary min-h-11 gap-2">
          <Plus size={16} aria-hidden />
          <T k="speaking.add" />
        </button>
        <input ref={fileInput} type="file" accept="application/pdf" multiple hidden onChange={handleFiles} />
      </header>

      <UploadQueue items={items} />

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

      {error && <p role="alert" className="text-sm text-destructive"><T k="speaking.loadFailed" /></p>}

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
            <LessonCard key={lesson.id} lesson={lesson} coverUrl={coverOf(lesson)} onRetry={handleRetry} busy={isBusy(lesson)} />
          ))}
        </div>
      )}
    </div>
  );
}
