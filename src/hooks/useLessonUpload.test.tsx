import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getLesson: vi.fn(),
  saveLesson: vi.fn(),
  markLessonReady: vi.fn(),
  setLessonStatus: vi.fn(),
  addClassToLesson: vi.fn(),
  requestTopicCard: vi.fn(),
  getSignedUrl: vi.fn(),
  renderPdf: vi.fn(),
  buildPreparePayload: vi.fn(),
  savePdfFile: vi.fn(),
  uploadCover: vi.fn(),
  openPdfFile: vi.fn(),
  sha256Hex: vi.fn(),
}));

vi.mock("../utils/sha256", () => ({ sha256Hex: m.sha256Hex }));

vi.mock("../services/pdfFileService", () => ({ savePdfFile: m.savePdfFile, openPdfFile: m.openPdfFile }));

vi.mock("../services/speakingLessonService", () => ({
  getLesson: m.getLesson,
  saveLesson: m.saveLesson,
  markLessonReady: m.markLessonReady,
  setLessonStatus: m.setLessonStatus,
  addClassToLesson: m.addClassToLesson,
  requestTopicCard: m.requestTopicCard,
  getSignedUrl: m.getSignedUrl,
  uploadCover: m.uploadCover,
}));
vi.mock("../services/speakingMaterialProcessor", () => ({
  renderPdf: m.renderPdf,
  buildPreparePayload: m.buildPreparePayload,
}));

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
    m.sha256Hex.mockResolvedValue("pdf1");
    m.uploadCover.mockImplementation(async (id: string) => `p/${id}/cover.webp`);
    m.markLessonReady.mockResolvedValue(undefined);
    m.setLessonStatus.mockResolvedValue(undefined);
    m.addClassToLesson.mockResolvedValue(undefined);
    m.renderPdf.mockResolvedValue(rendered);
    m.buildPreparePayload.mockResolvedValue({ titleEn: "t", category: "regular", pages: [] });
    m.requestTopicCard.mockResolvedValue({ topicCard, model: "gpt-x" });
    host = document.createElement("div");
    root = createRoot(host);
    act(() => root.render(<Probe />));
  });
  afterEach(() => act(() => root.unmount()));

  it("stores a file without preparing it: rendering -> uploading -> done", async () => {
    const render = deferred<typeof rendered>();
    const upload = deferred<string>();
    m.renderPdf.mockReturnValueOnce(render.promise);
    m.uploadCover.mockReturnValueOnce(upload.promise);

    act(() => latest.enqueue([file()]));
    await settle();
    expect(latest.items[0].state).toBe("rendering");
    render.resolve(rendered);
    await settle();
    expect(latest.items[0].state).toBe("uploading");
    upload.resolve(`p/${lessonId}/cover.webp`);
    await settle();
    expect(latest.items[0]).toMatchObject({ state: "done", lessonId });
    expect(m.saveLesson).toHaveBeenCalledTimes(1);
    expect(m.saveLesson.mock.calls[0][0]).toMatchObject({
      status: "uploaded",
      classIds: ["12345"],
      coverPath: `p/${lessonId}/cover.webp`,
      pdfFileId: "pdf1",
      pageTexts: ["t0", "t1"],
    });
    expect(m.requestTopicCard).not.toHaveBeenCalled();
  });

  it("fails, keeping no lesson, when the PDF cannot be stored", async () => {
    m.savePdfFile.mockRejectedValueOnce(new Error("type not allowed"));
    act(() => latest.enqueue([file()]));
    await settle();
    expect(latest.items[0]).toMatchObject({ state: "failed", error: "type not allowed" });
    expect(m.saveLesson).not.toHaveBeenCalled();
  });

  it("prepares from the PDF and makes the first used page the cover", async () => {
    const stored = { id: lessonId, status: "uploaded", pdfFileId: "pdf1", sourceFileName: fileName, pageTexts: ["t0", "t1"], category: "regular", titleEn: "T", latestClassDate: "2026-11-01T10:00" };
    const pdf = file();
    m.getLesson.mockResolvedValue(stored);
    m.openPdfFile.mockResolvedValue(pdf);
    act(() => latest.reprepare(lessonId));
    await settle();
    expect(m.renderPdf).toHaveBeenCalledWith(pdf);
    expect(m.uploadCover).toHaveBeenCalledWith(lessonId, rendered[1].image);
    expect(m.markLessonReady).toHaveBeenCalledWith(lessonId, { topicCard, model: "gpt-x", coverPath: `p/${lessonId}/cover.webp` });

    m.uploadCover.mockRejectedValueOnce(new Error("offline"));
    act(() => latest.reprepare(lessonId));
    await settle();
    expect(m.markLessonReady).toHaveBeenLastCalledWith(lessonId, { topicCard, model: "gpt-x", coverPath: undefined });
  });

  it("re-uploading an existing ready lesson only calls addClassToLesson", async () => {
    m.getLesson.mockResolvedValue({ id: lessonId, status: "ready", pdfFileId: "pdf1" });
    act(() => latest.enqueue([file()]));
    await settle();
    expect(m.addClassToLesson).toHaveBeenCalledWith(lessonId, "12345", "2026-11-01T10:00");
    expect(m.renderPdf).not.toHaveBeenCalled();
    expect(m.requestTopicCard).not.toHaveBeenCalled();
    expect(latest.items[0]).toMatchObject({ state: "done", existing: true });
  });

  it("re-uploading a file without a class in its name adds no class date", async () => {
    m.getLesson.mockResolvedValue({ id: "unit-1", status: "ready", pdfFileId: "pdf1" });
    act(() => latest.enqueue([file("Unit 1.pdf")]));
    await settle();
    expect(latest.items[0]).toMatchObject({ state: "done", existing: true });
    expect(m.addClassToLesson).not.toHaveBeenCalled();
  });

  describe("when the lesson has another PDF", () => {
    const stored = { id: lessonId, status: "ready", pdfFileId: "old", classIds: ["1"], classDates: ["2026-12-01T10:00"],
      latestClassDate: "2026-12-01T10:00", sessionCount: 3, topicCard };
    const copyId = `${lessonId}-newconte`;
    beforeEach(() => {
      m.getLesson.mockImplementation(async (id: string) => (id === lessonId ? stored : null));
      m.sha256Hex.mockResolvedValue("newcontent");
      m.savePdfFile.mockResolvedValue("newcontent");
    });

    it("asks before changing anything", async () => {
      act(() => latest.enqueue([file()]));
      await settle();
      expect(latest.items[0]).toMatchObject({ state: "done", differs: true });
      expect(m.savePdfFile).not.toHaveBeenCalled();
      expect(m.addClassToLesson).not.toHaveBeenCalled();
    });

    it("replaces the PDF and keeps the class records", async () => {
      act(() => latest.enqueue([file()]));
      await settle();
      act(() => latest.resolveDifferent(fileName, "replace"));
      await settle();
      expect(latest.items).toHaveLength(1);
      expect(latest.items[0].differs).toBeUndefined();
      const saved = m.saveLesson.mock.calls[0][0];
      expect(saved).toMatchObject({ id: lessonId, pdfFileId: "newcontent", status: "uploaded", sessionCount: 3,
        classIds: ["1", "12345"], classDates: ["2026-12-01T10:00", "2026-11-01T10:00"], latestClassDate: "2026-12-01T10:00" });
      expect(saved.topicCard).toBeUndefined();
    });

    it("keeps both, and knows the copy the next time", async () => {
      act(() => latest.enqueue([file()], "copy"));
      await settle();
      expect(m.saveLesson.mock.calls[0][0]).toMatchObject({ id: copyId, sessionCount: 0, classIds: ["12345"] });
      expect(latest.items[0]).toMatchObject({ state: "done", lessonId: copyId });

      m.getLesson.mockImplementation(async (id: string) => (id === lessonId ? stored : { id, pdfFileId: "newcontent" }));
      act(() => latest.enqueue([file()]));
      await settle();
      expect(m.saveLesson).toHaveBeenCalledTimes(1);
      expect(latest.items[0]).toMatchObject({ existing: true, lessonId: copyId });
    });
  });

  it("does not lose a second file of the same name", async () => {
    act(() => latest.enqueue([file("Unit 1.pdf"), file("Unit 1.pdf")]));
    await settle();
    expect(latest.items.map((i) => i.fileName)).toEqual(["Unit 1.pdf", "Unit 1.pdf (2)"]);
  });

  it("a failed first prepare marks the lesson failed; retry prepares again from storage", async () => {
    const stored = { id: lessonId, status: "uploaded", pdfFileId: "pdf1", pageTexts: ["t0", "t1"], category: "regular", titleEn: "T", latestClassDate: "2026-11-01T10:00" };
    m.getLesson.mockResolvedValue(stored);
    m.requestTopicCard.mockRejectedValueOnce(new Error("boom"));
    act(() => latest.reprepare(lessonId));
    await settle();
    expect(latest.items[0]).toMatchObject({ state: "failed", error: "boom", lessonId });
    expect(m.setLessonStatus).toHaveBeenLastCalledWith(lessonId, "failed");

    act(() => latest.retry(lessonId));
    await settle();
    expect(latest.items[0].state).toBe("done");
    expect(m.markLessonReady).toHaveBeenCalledWith(lessonId, { topicCard, model: "gpt-x", coverPath: `p/${lessonId}/cover.webp` });
  });

  it("retry after a render failure re-runs the file instead of reprepare", async () => {
    m.renderPdf.mockRejectedValueOnce(new Error("bad pdf"));
    act(() => latest.enqueue([file()]));
    await settle();
    expect(latest.items[0].state).toBe("failed");
    act(() => latest.retry(fileName));
    await settle();
    expect(m.renderPdf).toHaveBeenCalledTimes(2);
    expect(latest.items[0].state).toBe("done");
  });

  it.each(["uploaded", "failed", "preparing"])("re-uploading a stored %s lesson only adds the class", async (status) => {
    m.getLesson.mockResolvedValue({ id: lessonId, status, pdfFileId: "pdf1" });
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

  it("reprepare re-saves the lesson as ready", async () => {
    const stored = { id: lessonId, status: "ready", pdfFileId: "pdf1", pageTexts: ["t0", "t1"], category: "regular", titleEn: "T", sourceFileName: "s.pdf", latestClassDate: "2026-11-01T10:00", classIds: [], classDates: [], pageCount: 2, sessionCount: 0 };
    m.getLesson.mockResolvedValue(stored);
    act(() => latest.reprepare(lessonId));
    await settle();
    expect(latest.items[0]).toMatchObject({ fileName: lessonId, state: "done" });
    expect(m.markLessonReady).toHaveBeenCalled();
  });

  it("a failed reprepare of a lesson that has a topic card restores it to ready", async () => {
    const stored = { id: lessonId, status: "ready", topicCard, pdfFileId: "pdf1", pageTexts: ["t0", "t1"], category: "regular", titleEn: "T", sourceFileName: "s.pdf", latestClassDate: "2026-11-01T10:00", classIds: [], classDates: [], pageCount: 2, sessionCount: 0 };
    m.getLesson.mockResolvedValue(stored);
    m.requestTopicCard.mockRejectedValueOnce(new Error("quota"));
    act(() => latest.reprepare(lessonId));
    await settle();
    expect(latest.items[0]).toMatchObject({ state: "failed", error: "quota" });
    expect(m.setLessonStatus).toHaveBeenLastCalledWith(lessonId, "ready");
    expect(m.setLessonStatus).not.toHaveBeenCalledWith(lessonId, "failed");
  });

  it("a reprepare that cannot load the PDF does not leave the lesson stuck in preparing", async () => {
    const stored = { id: lessonId, status: "failed", pdfFileId: "pdf1", pageTexts: ["t0"], category: "regular", titleEn: "T", latestClassDate: "2026-11-01T10:00" };
    m.getLesson.mockResolvedValue(stored);
    m.openPdfFile.mockRejectedValueOnce(new Error("offline"));
    act(() => latest.reprepare(lessonId));
    await settle();
    expect(latest.items[0].state).toBe("failed");
    expect(m.setLessonStatus).toHaveBeenLastCalledWith(lessonId, "failed");
  });
});
