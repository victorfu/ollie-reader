import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ listLessons: vi.fn(), addClassToLesson: vi.fn(), listPdfFiles: vi.fn() }));
vi.mock("./speakingLessonService", () => ({ listLessons: m.listLessons, addClassToLesson: m.addClassToLesson }));
vi.mock("./pdfFileService", () => ({ listPdfFiles: m.listPdfFiles }));
import { setAsideImported } from "./importedMaterials";

const unit39 = "20240825_1900_4666847_Lv3 NCL A3 Unit 39.pdf";
beforeEach(() => {
  vi.resetAllMocks();
  m.listLessons.mockResolvedValue([
    { id: "lv3-ncl-a3-unit-39", sourceFileName: unit39, pdfFileId: "p39", classDates: ["2024-08-25T19:00"] },
    { id: "unit-1-abcdef12", sourceFileName: "Unit 1.pdf", pdfFileId: "copy", classDates: ["2026-01-01T10:00"] },
  ]);
  m.listPdfFiles.mockResolvedValue([{ id: "p39", size: 100 }, { id: "copy", size: 70 }]);
});

it("sets aside what is imported, and keeps new lessons and changed files", async () => {
  const changed = { name: unit39, size: 101 };
  const unseen = { name: "20240827_1900_4680552_Lv3 NCL A3 Unit 40.pdf", size: 100 };
  expect(await setAsideImported([{ name: unit39, size: 100 }, changed, unseen, { name: "Unit 1.pdf", size: 70 }]))
    .toEqual({ wanted: [changed, unseen], imported: 2 });
  expect(m.addClassToLesson).not.toHaveBeenCalled();
});

it("records a new class date without needing the file", async () => {
  const again = { name: "20240901_1900_777_Lv3 NCL A3 Unit 39.pdf", size: 100 };
  expect(await setAsideImported([again])).toEqual({ wanted: [], imported: 1 });
  expect(m.addClassToLesson).toHaveBeenCalledWith("lv3-ncl-a3-unit-39", "777", "2024-09-01T19:00");
  m.addClassToLesson.mockRejectedValueOnce(new Error("offline"));
  expect(await setAsideImported([again])).toEqual({ wanted: [again], imported: 0 });
});

it("trusts only the full file name when the provider gives no size", async () => {
  const other = { name: "20240901_1900_777_Lv3 NCL A3 Unit 39.pdf" };
  expect(await setAsideImported([{ name: unit39 }, other])).toEqual({ wanted: [other], imported: 1 });
});

it("keeps every file when lessons cannot be read", async () => {
  m.listLessons.mockRejectedValue(new Error("offline"));
  expect(await setAsideImported([{ name: unit39, size: 100 }])).toMatchObject({ imported: 0, wanted: [{ name: unit39 }] });
});
