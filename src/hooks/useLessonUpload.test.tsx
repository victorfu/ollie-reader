import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getLesson: vi.fn(),
  saveLesson: vi.fn(),
  markLessonReady: vi.fn(),
  setLessonStatus: vi.fn(),
  addClassToLesson: vi.fn(),
  uploadPageImage: vi.fn(),
  requestTopicCard: vi.fn(),
  getSignedUrl: vi.fn(),
  renderPdf: vi.fn(),
  buildPreparePayload: vi.fn(),
  loadStoredPages: vi.fn(),
  savePdfFile: vi.fn(),
  linkLessonPdf: vi.fn(),
}));

vi.mock("../services/pdfFileService", () => ({ savePdfFile: m.savePdfFile }));

vi.mock("../services/speakingLessonService", () => ({
  getLesson: m.getLesson,
  saveLesson: m.saveLesson,
  markLessonReady: m.markLessonReady,
  setLessonStatus: m.setLessonStatus,
  addClassToLesson: m.addClassToLesson,
  uploadPageImage: m.uploadPageImage,
  requestTopicCard: m.requestTopicCard,
  getSignedUrl: m.getSignedUrl,
  linkLessonPdf: m.linkLessonPdf,
}));
vi.mock("../services/speakingMaterialProcessor", () => ({
  renderPdf: m.renderPdf,
  buildPreparePayload: m.buildPreparePayload,
  loadStoredPages: m.loadStoredPages,
}));

import { LESSON_COPY_MARK } from "../utils/lessonCopy";
import { useLessonUpload } from "./useLessonUpload";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const topicCard = {
  summary: "s",
  pages: [
    { pageIndex: 0, skip: true, visualDescription: "cover" },
    { pageIndex: 1, skip: false, visualDescription: "p" },
  ],
  keywords: [],
  segments: [],
};
const fileName = "20261101_1000_12345_Lv5 NCL A5 Unit 3.pdf";
const lessonId = "lv5-ncl-a5-unit-3";
const rendered = [0, 1].map((i) => ({ pageIndex: i, text: `t${i}`, image: new Blob(["x"]) }));

let latest: ReturnType<typeof useLessonUpload>;
let root: Root;
let host: HTMLDivElement;

function Probe() {
  const hook = useLessonUpload();
  useEffect(() => {
    latest = hook;
  });
  return null;
}
const file = (name = fileName) => new File(["%PDF"], name, { type: "application/pdf" });
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
async function settle() {
  await act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
}

describe("useLessonUpload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.getLesson.mockResolvedValue(null);
    m.saveLesson.mockResolvedValue(undefined);
    m.savePdfFile.mockResolvedValue("pdf1");
    m.markLessonReady.mockResolvedValue(undefined);
    m.setLessonStatus.mockResolvedValue(undefined);
    m.addClassToLesson.mockResolvedValue(undefined);
    m.renderPdf.mockResolvedValue(rendered);
    m.uploadPageImage.mockImplementation(async (id: string, i: number) => `p/${id}/${i}.webp`);
    m.buildPreparePayload.mockResolvedValue({ titleEn: "t", category: "regular", pages: [] });
    m.requestTopicCard.mockResolvedValue({ topicCard, model: "gpt-x" });
    m.loadStoredPages.mockResolvedValue(rendered);
    host = document.createElement("div");
    root = createRoot(host);
    act(() => root.render(<Probe />));
  });
  afterEach(() => act(() => root.unmount()));

  it("stores a file without preparing it: rendering -> uploading -> done", async () => {
    const render = deferred<typeof rendered>();
    const upload = deferred<string>();
    m.renderPdf.mockReturnValueOnce(render.promise);
    m.uploadPageImage.mockReturnValueOnce(upload.promise);

    act(() => latest.enqueue([file()]));
    await settle();
    expect(latest.items[0].state).toBe("rendering");
    render.resolve(rendered);
    await settle();
    expect(latest.items[0].state).toBe("uploading");
    upload.resolve(`p/${lessonId}/0.webp`);
    await settle();
    expect(latest.items[0]).toMatchObject({ state: "done", lessonId });
    expect(m.saveLesson).toHaveBeenCalledTimes(1);
    expect(m.saveLesson.mock.calls[0][0]).toMatchObject({
      status: "uploaded",
      classIds: ["12345"],
      coverPath: `p/${lessonId}/0.webp`,
      pagePaths: [`p/${lessonId}/0.webp`, `p/${lessonId}/1.webp`],
      pageTexts: ["t0", "t1"],
    });
    expect(m.requestTopicCard).not.toHaveBeenCalled();
  });

  it("keeps the original PDF for new and existing lessons, without failing the lesson", async () => {
    const pdf = file();
    act(() => latest.enqueue([pdf]));
    await settle();
    expect(m.savePdfFile).toHaveBeenCalledWith(pdf);
    expect(m.saveLesson.mock.calls[0][0].pdfFileId).toBe("pdf1");
    m.getLesson.mockResolvedValue({ id: lessonId, status: "ready", pagePaths: ["a"] });
    act(() => latest.enqueue([pdf]));
    await settle();
    expect(m.linkLessonPdf).toHaveBeenCalledExactlyOnceWith(lessonId, "pdf1");
    m.savePdfFile.mockRejectedValueOnce(new Error("full"));
    act(() => latest.enqueue([pdf]));
    await settle();
    expect(latest.items[0]).toMatchObject({ state: "done", existing: true, fileNotSaved: true });
    expect(m.linkLessonPdf).toHaveBeenCalledOnce();
  });

  it("never stores a PDF rebuilt from a lesson as its original", async () => {
    m.getLesson.mockResolvedValue({ id: lessonId, status: "ready", pagePaths: ["a"] });
    act(() => latest.enqueue([new File(["%PDF", LESSON_COPY_MARK], fileName)]));
    await settle();
    expect(latest.items[0]).toMatchObject({ state: "done", fileNotSaved: undefined });
    expect(m.savePdfFile).not.toHaveBeenCalled();
  });

  it("re-uploading an existing ready lesson only calls addClassToLesson", async () => {
    m.getLesson.mockResolvedValue({ id: lessonId, status: "ready", pagePaths: ["a"] });
    act(() => latest.enqueue([file()]));
    await settle();
    expect(m.addClassToLesson).toHaveBeenCalledWith(lessonId, "12345", "2026-11-01T10:00");
    expect(m.renderPdf).not.toHaveBeenCalled();
    expect(m.requestTopicCard).not.toHaveBeenCalled();
    expect(latest.items[0]).toMatchObject({ state: "done", existing: true });
  });

  it("a failed first prepare marks the lesson failed; retry prepares again from storage", async () => {
    const stored = { id: lessonId, status: "uploaded", pagePaths: ["a", "b"], pageTexts: ["t0", "t1"], category: "regular", titleEn: "T", latestClassDate: "2026-11-01T10:00" };
    m.getLesson.mockResolvedValue(stored);
    m.requestTopicCard.mockRejectedValueOnce(new Error("boom"));
    act(() => latest.reprepare(lessonId));
    await settle();
    expect(latest.items[0]).toMatchObject({ state: "failed", error: "boom", lessonId });
    expect(m.setLessonStatus).toHaveBeenLastCalledWith(lessonId, "failed");

    act(() => latest.retry(lessonId));
    await settle();
    expect(m.uploadPageImage).not.toHaveBeenCalled();
    expect(latest.items[0].state).toBe("done");
    expect(m.markLessonReady).toHaveBeenCalledWith(lessonId, { topicCard, model: "gpt-x", coverPath: "b" });
  });

  it("retry after a render failure re-runs the file instead of reprepare", async () => {
    m.renderPdf.mockRejectedValueOnce(new Error("bad pdf"));
    act(() => latest.enqueue([file()]));
    await settle();
    expect(latest.items[0].state).toBe("failed");
    act(() => latest.retry(fileName));
    await settle();
    expect(m.renderPdf).toHaveBeenCalledTimes(2);
    expect(m.loadStoredPages).not.toHaveBeenCalled();
    expect(latest.items[0].state).toBe("done");
  });

  it.each(["uploaded", "failed", "preparing"])("re-uploading a stored %s lesson only adds the class", async (status) => {
    m.getLesson.mockResolvedValue({ id: lessonId, status, pagePaths: ["a", "b"] });
    act(() => latest.enqueue([file()]));
    await settle();
    expect(m.addClassToLesson).toHaveBeenCalledWith(lessonId, "12345", "2026-11-01T10:00");
    expect(m.renderPdf).not.toHaveBeenCalled();
    expect(m.requestTopicCard).not.toHaveBeenCalled();
    expect(latest.items[0].state).toBe("done");
  });

  it("continues the queue after one file fails", async () => {
    m.renderPdf.mockRejectedValueOnce(new Error("bad pdf"));
    act(() => latest.enqueue([file("20261101_1000_1_Lv5 NCL A5 Unit 3.pdf"), file("20261102_1000_2_Lv5 NCL A5 Unit 4.pdf")]));
    await settle();
    expect(latest.items.map((i) => i.state)).toEqual(["failed", "done"]);
  });

  it("reprepare rebuilds from stored pages and re-saves the lesson as ready", async () => {
    const stored = { id: lessonId, status: "ready", pagePaths: ["a", "b"], pageTexts: ["t0", "t1"], category: "regular", titleEn: "T", sourceFileName: "s.pdf", latestClassDate: "2026-11-01T10:00", classIds: [], classDates: [], pageCount: 2, sessionCount: 0 };
    m.getLesson.mockResolvedValue(stored);
    act(() => latest.reprepare(lessonId));
    await settle();
    expect(m.uploadPageImage).not.toHaveBeenCalled();
    expect(latest.items[0]).toMatchObject({ fileName: lessonId, state: "done" });
    expect(m.markLessonReady).toHaveBeenCalled();
  });

  it("a failed reprepare of a lesson that has a topic card restores it to ready", async () => {
    const stored = { id: lessonId, status: "ready", topicCard, pagePaths: ["a", "b"], pageTexts: ["t0", "t1"], category: "regular", titleEn: "T", sourceFileName: "s.pdf", latestClassDate: "2026-11-01T10:00", classIds: [], classDates: [], pageCount: 2, sessionCount: 0 };
    m.getLesson.mockResolvedValue(stored);
    m.requestTopicCard.mockRejectedValueOnce(new Error("quota"));
    act(() => latest.reprepare(lessonId));
    await settle();
    expect(latest.items[0]).toMatchObject({ state: "failed", error: "quota" });
    expect(m.setLessonStatus).toHaveBeenLastCalledWith(lessonId, "ready");
    expect(m.setLessonStatus).not.toHaveBeenCalledWith(lessonId, "failed");
  });

  it("a reprepare that cannot load stored pages does not leave the lesson stuck in preparing", async () => {
    const stored = { id: lessonId, status: "failed", pagePaths: ["a"], pageTexts: ["t0"], category: "regular", titleEn: "T", latestClassDate: "2026-11-01T10:00" };
    m.getLesson.mockResolvedValue(stored);
    m.loadStoredPages.mockRejectedValueOnce(new Error("offline"));
    act(() => latest.reprepare(lessonId));
    await settle();
    expect(latest.items[0].state).toBe("failed");
    expect(m.setLessonStatus).toHaveBeenLastCalledWith(lessonId, "failed");
  });
});
