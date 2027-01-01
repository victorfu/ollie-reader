import { useCallback, useEffect, useRef, useState } from "react";
import {
  addClassToLesson,
  getLesson,
  getSignedUrl,
  linkLessonPdf,
  markLessonReady,
  requestTopicCard,
  saveLesson,
  setLessonStatus,
  uploadPageImage,
} from "../services/speakingLessonService";
import { savePdfFile } from "../services/pdfFileService";
import { buildPreparePayload, loadStoredPages, renderPdf } from "../services/speakingMaterialProcessor";
import { isLessonCopy } from "../utils/lessonCopy";
import { parseMaterialFileName, type ParsedMaterial } from "../utils/oikidMaterialName";
import type { SpeakingLesson } from "../types/speakingLesson";
import { logger } from "../utils/logger";

export interface UploadItem {
  fileName: string;
  lessonId?: string;
  state: "queued" | "rendering" | "uploading" | "preparing" | "done" | "failed";
  error?: string;
  /** The lesson was already there, so this file was not uploaded. */
  existing?: boolean;
  /** The lesson is saved, but its original PDF could not be kept. */
  fileNotSaved?: boolean;
}

type Job =
  | { kind: "file"; fileName: string; file: File }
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

/** Keeps the original PDF for the reader. The lesson works without it, so this never fails the upload. */
async function keepOriginal(file: File): Promise<Pick<UploadItem, "fileNotSaved"> & { pdfFileId?: string }> {
  try {
    if (await isLessonCopy(file)) return {};
    return { pdfFileId: await savePdfFile(file) };
  } catch (error) {
    logger.error("Saving the lesson PDF failed", error);
    return { fileNotSaved: true };
  }
}

export function useLessonUpload() {
  const [items, setItems] = useState<UploadItem[]>([]);
  const files = useRef(new Map<string, File>());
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
          coverPath: lesson.pagePaths[coverIndex] ?? lesson.pagePaths[0],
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
      let pages: Awaited<ReturnType<typeof loadStoredPages>>;
      try {
        pages = await loadStoredPages(lesson.pageTexts, lesson.pagePaths, getSignedUrl);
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
        const existing = await getLesson(meta.lessonId);
        if (existing && (existing.status === "ready" || existing.pagePaths.length > 0)) {
          await addClassToLesson(meta.lessonId, meta.classId, meta.classDate);
          const { pdfFileId, fileNotSaved } = await keepOriginal(job.file);
          // Lessons are matched by name, so a kept original is never swapped for another PDF.
          if (pdfFileId && !existing.pdfFileId) await linkLessonPdf(meta.lessonId, pdfFileId);
          patch(fileName, { state: "done", existing: true, fileNotSaved });
          return;
        }

        patch(fileName, { state: "rendering" });
        const pages = await renderPdf(job.file);
        patch(fileName, { state: "uploading" });
        const pagePaths: string[] = [];
        for (const page of pages) pagePaths.push(await uploadPageImage(meta.lessonId, page.pageIndex, page.image));
        const { pdfFileId, fileNotSaved } = await keepOriginal(job.file);
        const lesson: SpeakingLesson = {
          id: meta.lessonId,
          classIds: meta.classId ? [meta.classId] : [],
          classDates: [meta.classDate],
          latestClassDate: meta.classDate,
          category: meta.category,
          level: meta.level,
          unit: meta.unit,
          titleEn: meta.titleEn,
          titleZh: meta.titleZh,
          sourceFileName: job.file.name,
          pdfFileId,
          pageCount: pages.length,
          coverPath: pagePaths[0],
          pagePaths,
          pageTexts: pages.map((p) => p.text),
          status: "uploaded",
          sessionCount: existing?.sessionCount ?? 0,
        };
        await saveLesson(lesson);
        patch(fileName, { state: "done", fileNotSaved });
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
    (selected: File[]) => {
      for (const file of selected) {
        files.current.set(file.name, file);
        start({ kind: "file", fileName: file.name, file }, { fileName: file.name, state: "queued" });
      }
    },
    [start],
  );

  const retry = useCallback(
    (fileName: string) => {
      const item = items.find((i) => i.fileName === fileName);
      if (!item || item.state !== "failed") return;
      const file = files.current.get(fileName);
      if (file) {
        start({ kind: "file", fileName, file }, { fileName, state: "queued" });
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

  return { items, enqueue, retry, reprepare };
}
