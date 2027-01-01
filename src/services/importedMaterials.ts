import { parseMaterialFileName } from "../utils/oikidMaterialName";
import { logger } from "../utils/logger";
import { listPdfFiles } from "./pdfFileService";
import { addClassToLesson, listLessons } from "./speakingLessonService";

/**
 * Sets aside files that are lessons already, before spending a download on
 * them. A class on a new date is still recorded. Judged by name and size; a
 * file that only might be there is kept, as the upload compares contents.
 */
export async function setAsideImported<T extends { name: string; size?: number }>(
  files: T[],
): Promise<{ wanted: T[]; imported: number }> {
  let lessons: Awaited<ReturnType<typeof listLessons>>;
  let sizes: Map<string, number>;
  try {
    const [stored, pdfs] = await Promise.all([listLessons(), listPdfFiles()]);
    lessons = stored;
    sizes = new Map(pdfs.map(({ id, size }) => [id, size]));
  } catch (error) {
    logger.error("Imported lessons could not be compared", error);
    return { wanted: files, imported: 0 };
  }
  const now = new Date();
  const known = lessons.map((lesson) => ({ lesson, nameId: parseMaterialFileName(lesson.sourceFileName, now).lessonId }));

  const wanted: T[] = [];
  for (const file of files) {
    const { lessonId, classId, classDate } = parseMaterialFileName(file.name, now);
    const match = known.find(({ lesson, nameId }) => {
      const size = sizes.get(lesson.pdfFileId);
      return nameId === lessonId && (file.size && size ? file.size === size : lesson.sourceFileName === file.name);
    })?.lesson;
    try {
      if (match && classId && !match.classDates.includes(classDate)) await addClassToLesson(match.id, classId, classDate);
      if (!match) wanted.push(file);
    } catch (error) {
      logger.error("Class date could not be added", error);
      wanted.push(file);
    }
  }
  return { wanted, imported: files.length - wanted.length };
}
