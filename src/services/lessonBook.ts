import type { SpeakingLesson } from "../types/speakingLesson";
import { logger } from "../utils/logger";
import { openPdfFile } from "./pdfFileService";
import { getLesson, getSignedUrl } from "./speakingLessonService";
import { loadStoredPages } from "./speakingMaterialProcessor";

const PARALLEL_DOWNLOADS = 6;

/** A lesson's material as a PDF: the original when it was kept, otherwise one rebuilt from the stored pages. */
export async function openLessonPdf(
  { id, pdfFileId, sourceFileName, titleEn }: SpeakingLesson, signal: AbortSignal,
): Promise<File> {
  const name = sourceFileName || `${titleEn}.pdf`;
  if (pdfFileId) {
    try {
      return await openPdfFile({ id: pdfFileId, name });
    } catch (error) {
      logger.warn("Original lesson PDF is unavailable; rebuilding it", error);
    }
  }
  signal.throwIfAborted();
  const lesson = await getLesson(id);
  if (!lesson?.pagePaths.length) throw new Error("找不到教材頁面");
  const { pagePaths, pageTexts } = lesson;
  const pages: { image: Blob; text: string }[] = [];
  for (let i = 0; i < pagePaths.length; i += PARALLEL_DOWNLOADS) {
    const batch = await Promise.all(pagePaths.slice(i, i + PARALLEL_DOWNLOADS).map((path, j) =>
      loadStoredPages([pageTexts[i + j] ?? ""], [path], getSignedUrl, signal)));
    pages.push(...batch.flat());
  }
  const { createLessonPdf } = await import("../utils/lessonPdf");
  const pdf = await createLessonPdf(titleEn, pages);
  signal.throwIfAborted();
  return new File([pdf], name, { type: "application/pdf" });
}
