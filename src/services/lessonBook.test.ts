import { beforeEach, expect, it, vi } from "vitest";
import type { SpeakingLesson } from "../types/speakingLesson";

const m = vi.hoisted(() => ({
  openPdfFile: vi.fn(), getLesson: vi.fn(), getSignedUrl: vi.fn(), loadStoredPages: vi.fn(), createLessonPdf: vi.fn(),
}));
vi.mock("./pdfFileService", () => m);
vi.mock("./speakingLessonService", () => m);
vi.mock("./speakingMaterialProcessor", () => m);
vi.mock("../utils/lessonPdf", () => m);
import { openLessonPdf } from "./lessonBook";

const lesson = {
  id: "l", titleEn: "Cindy", sourceFileName: "cindy.pdf", pdfFileId: "pdf1",
  pagePaths: Array.from({ length: 8 }, (_, i) => `p${i}`), pageTexts: Array.from({ length: 8 }, (_, i) => `t${i}`),
} as unknown as SpeakingLesson;
const signal = new AbortController().signal;

beforeEach(() => {
  vi.resetAllMocks();
  m.getLesson.mockResolvedValue(lesson);
  m.loadStoredPages.mockImplementation(async ([text]: string[], [path]: string[]) => [{ text, image: path }]);
  m.createLessonPdf.mockResolvedValue(new Blob(["pdf"]));
});

it("opens the original PDF when it was kept", async () => {
  const original = new File(["x"], "cindy.pdf");
  m.openPdfFile.mockResolvedValue(original);
  expect(await openLessonPdf(lesson, signal)).toBe(original);
  expect(m.getLesson).not.toHaveBeenCalled();
});

it("rebuilds the book in page order when the original is missing", async () => {
  m.openPdfFile.mockRejectedValue(new Error("gone"));
  const file = await openLessonPdf(lesson, signal);
  expect(file).toMatchObject({ name: "cindy.pdf", type: "application/pdf" });
  expect(m.createLessonPdf.mock.calls[0][1].map((page: { text: string }) => page.text)).toEqual(lesson.pageTexts);
});
