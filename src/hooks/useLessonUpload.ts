import { useCallback, useEffect, useRef, useState } from "react";
import {
  addClassToLesson,
  getLesson,
  markLessonReady,
  requestTopicCard,
  saveLesson,
  setLessonStatus,
  uploadCover,
} from "../services/speakingLessonService";
import { openPdfFile, savePdfFile } from "../services/pdfFileService";
import { buildPreparePayload, renderPdf } from "../services/speakingMaterialProcessor";
import { parseMaterialFileName, type ParsedMaterial } from "../utils/oikidMaterialName";
import type { SpeakingLesson } from "../types/speakingLesson";
import { logger } from "../utils/logger";
import { sha256Hex } from "../utils/sha256";

export interface UploadItem {
  fileName: string;
  lessonId?: string;
  state: "queued" | "rendering" | "uploading" | "preparing" | "done" | "failed";
  error?: string;
  /** The lesson was already there, so this file was not uploaded. */
  existing?: boolean;
  /** A lesson of this name has another PDF. Nothing is changed until `resolveDifferent`. */
  differs?: boolean;
}

/** What to do with a PDF whose lesson name is taken by another PDF. */
export type DifferentChoice = "replace" | "copy";

type Job =
  | { kind: "file"; fileName: string; file: File; different?: DifferentChoice }
  | { kind: "reprepare"; fileName: string; lessonId: string };

function metaOf(lesson: SpeakingLesson): ParsedMaterial {
  return {
    lessonId: lesson.id,
    classDate: lesson.latestClassDate,
    category: lesson.category,
    level: lesson.level,
    unit: lesson.unit,
    titleEn: lesson.titleEn,
    titleZh: lesson.titleZh,
  };
}

export function useLessonUpload() {
  const [items, setItems] = useState<UploadItem[]>([]);
  const files = useRef(new Map<string, { file: File; different?: DifferentChoice }>());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const active = useRef(new Set<string>());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const patch = useCallback((fileName: string, change: Partial<UploadItem>) => {
    if (!mounted.current) return;
    setItems((prev) => prev.map((i) => (i.fileName === fileName ? { ...i, ...change } : i)));
  }, []);

  /** After a failed (re)prepare: a lesson that still has a topic card stays usable; only one without is failed. */
  const markPrepareFailed = useCallback(async (lesson: SpeakingLesson) => {
    await setLessonStatus(lesson.id, lesson.topicCard ? "ready" : "failed").catch((e) => logger.error("setLessonStatus failed", e));
  }, []);

  /** Ask the server for the topic card and mark the (already saved) lesson ready. */
  const prepare = useCallback(
    async (fileName: string, lesson: SpeakingLesson, meta: ParsedMaterial, pages: Awaited<ReturnType<typeof renderPdf>>) => {
      patch(fileName, { state: "preparing", error: undefined });
      try {
        const payload = await buildPreparePayload(meta, pages);
        const { topicCard, model } = await requestTopicCard(payload);
        const coverIndex = topicCard.pages.find((p) => !p.skip)?.pageIndex ?? 0;
        await markLessonReady(lesson.id, {
          topicCard,
          model,
          coverPath: await uploadCover(lesson.id, (pages[coverIndex] ?? pages[0]).image).catch((e) => {
            // The lesson keeps its first page as cover.
            logger.error("Cover upload failed", e);
            return undefined;
          }),
        });
        patch(fileName, { state: "done" });
      } catch (error) {
        await markPrepareFailed(lesson);
        throw error;
      }
    },
    [patch, markPrepareFailed],
  );

  const prepareStored = useCallback(
    async (fileName: string, lesson: SpeakingLesson) => {
      patch(fileName, { state: "preparing", error: undefined, lessonId: lesson.id });
      await setLessonStatus(lesson.id, "preparing");
      let pages: Awaited<ReturnType<typeof renderPdf>>;
      try {
        pages = await renderPdf(await openPdfFile({ id: lesson.pdfFileId, name: lesson.sourceFileName }));
      } catch (error) {
        await markPrepareFailed(lesson);
        throw error;
      }
      await prepare(fileName, lesson, metaOf(lesson), pages);
    },
    [patch, prepare, markPrepareFailed],
  );

  const runJob = useCallback(
    async (job: Job) => {
      const { fileName } = job;
      try {
        if (job.kind === "reprepare") {
          const lesson = await getLesson(job.lessonId);
          if (!lesson) throw new Error("找不到教材");
          await prepareStored(fileName, lesson);
          return;
        }
        const meta = parseMaterialFileName(job.file.name, new Date());
        patch(fileName, { lessonId: meta.lessonId });
        let lessonId = meta.lessonId;
        let previous = await getLesson(lessonId);
        if (previous?.pdfFileId) {
          const contentId = await sha256Hex(job.file);
          const copyId = `${lessonId}-${contentId.slice(0, 8)}`;
          const same = previous.pdfFileId === contentId ? previous : await getLesson(copyId);
          if (same) {
            // Without a class in its name the date is only today's, not a class that took place.
            if (meta.classId) await addClassToLesson(same.id, meta.classId, meta.classDate);
            patch(fileName, { state: "done", existing: true, lessonId: same.id });
            return;
          }
          if (!job.different) {
            patch(fileName, { state: "done", differs: true });
            return;
          }
          if (job.different === "copy") {
            lessonId = copyId;
            previous = null;
            patch(fileName, { lessonId });
          }
        }
        const classDates = [...new Set([...(previous?.classDates ?? []), ...(previous && !meta.classId ? [] : [meta.classDate])])];

        patch(fileName, { state: "rendering" });
        const pages = await renderPdf(job.file);
        patch(fileName, { state: "uploading" });
        const pdfFileId = await savePdfFile(job.file);
        const coverPath = await uploadCover(lessonId, pages[0].image);
        const lesson: SpeakingLesson = {
          id: lessonId,
          classIds: [...new Set([...(previous?.classIds ?? []), ...(meta.classId ? [meta.classId] : [])])],
          classDates,
          latestClassDate: [...classDates, previous?.latestClassDate ?? ""].sort().pop() || meta.classDate,
          category: meta.category,
          level: meta.level,
          unit: meta.unit,
          titleEn: meta.titleEn,
          titleZh: meta.titleZh,
          sourceFileName: job.file.name,
          pdfFileId,
          pageCount: pages.length,
          coverPath,
          pageTexts: pages.map((p) => p.text),
          status: "uploaded",
          sessionCount: previous?.sessionCount ?? 0,
        };
        await saveLesson(lesson);
        patch(fileName, { state: "done" });
      } catch (error) {
        logger.error("Lesson upload failed", error);
        patch(fileName, { state: "failed", error: error instanceof Error ? error.message : String(error) });
      }
    },
    [patch, prepareStored],
  );

  const schedule = useCallback(
    (job: Job) => {
      queue.current = queue.current.then(async () => {
        await runJob(job);
        active.current.delete(job.fileName);
      });
    },
    [runJob],
  );

  const start = useCallback(
    (job: Job, item: UploadItem) => {
      if (active.current.has(job.fileName)) return;
      active.current.add(job.fileName);
      setItems((prev) =>
        prev.some((i) => i.fileName === item.fileName)
          ? prev.map((i) => (i.fileName === item.fileName ? item : i))
          : [...prev, item],
      );
      schedule(job);
    },
    [schedule],
  );

  const enqueue = useCallback(
    (selected: File[], different?: DifferentChoice) => {
      for (const file of selected) {
        // Folders can hold different files of one name; each gets its own row.
        let fileName = file.name;
        for (let n = 2; active.current.has(fileName); n++) fileName = `${file.name} (${n})`;
        files.current.set(fileName, { file, different });
        start({ kind: "file", fileName, file, different }, { fileName, state: "queued" });
      }
    },
    [start],
  );

  const resolveDifferent = useCallback(
    (fileName: string, different: DifferentChoice) => {
      const file = files.current.get(fileName)?.file;
      if (!file) return;
      files.current.set(fileName, { file, different });
      start({ kind: "file", fileName, file, different }, { fileName, state: "queued" });
    },
    [start],
  );

  const retry = useCallback(
    (fileName: string) => {
      const item = items.find((i) => i.fileName === fileName);
      if (!item || item.state !== "failed") return;
      const stored = files.current.get(fileName);
      if (stored) {
        start({ kind: "file", fileName, ...stored }, { fileName, state: "queued" });
      } else if (item.lessonId) {
        start(
          { kind: "reprepare", fileName, lessonId: item.lessonId },
          { fileName, lessonId: item.lessonId, state: "queued" },
        );
      }
    },
    [items, start],
  );

  const reprepare = useCallback(
    (lessonId: string) => {
      const fileName = `${lessonId}`;
      start({ kind: "reprepare", fileName, lessonId }, { fileName, lessonId, state: "queued" });
    },
    [start],
  );

  return { items, enqueue, retry, reprepare, resolveDifferent };
}
