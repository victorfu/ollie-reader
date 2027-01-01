/** Trailing PDF comment on a file rebuilt from a lesson, so it is never stored as the lesson's original. */
export const LESSON_COPY_MARK = "\n%ollie-lesson-copy\n";

export async function isLessonCopy(file: Blob): Promise<boolean> {
  return new TextDecoder().decode(await file.slice(-LESSON_COPY_MARK.length).arrayBuffer()) === LESSON_COPY_MARK;
}
