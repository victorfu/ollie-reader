import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SpeakingLesson } from "../../types/speakingLesson";

const mocks = vi.hoisted(() => ({
  lessons: [] as unknown[],
  refresh: vi.fn(),
  enqueue: vi.fn(),
  retry: vi.fn(),
  reprepare: vi.fn(),
  items: [] as unknown[],
  signed: vi.fn(),
  deleteLesson: vi.fn(),
  resolveDifferent: vi.fn(),
  setAside: vi.fn(),
  cloud: null as null | { choose: (files: unknown[]) => Promise<unknown[]>; onFiles: (files: unknown[]) => void },
}));
vi.mock("../../services/importedMaterials", () => ({ setAsideImported: mocks.setAside }));
vi.mock("../common/CloudImport", () => ({ CloudImport: (props: typeof mocks.cloud) => { mocks.cloud = props; return null; } }));
vi.mock("../../hooks/useSpeakingLessons", () => ({
  useSpeakingLessons: () => ({ lessons: mocks.lessons, isLoading: false, refresh: mocks.refresh }),
}));
vi.mock("../../hooks/useLessonUpload", () => ({
  useLessonUpload: () => ({ items: mocks.items, enqueue: mocks.enqueue, retry: mocks.retry, reprepare: mocks.reprepare, resolveDifferent: mocks.resolveDifferent }),
}));
vi.mock("../../services/speakingLessonService", () => ({ getSignedUrl: mocks.signed, deleteLesson: mocks.deleteLesson }));
import SpeakingLessonsPage from "./SpeakingLessonsPage";

const lesson = (id: string, over: Partial<SpeakingLesson> = {}): SpeakingLesson => ({
  id, classIds: [], classDates: [], latestClassDate: "2026-01-01", category: "regular",
  titleEn: id, sourceFileName: `${id}.pdf`, pageCount: 1, pdfFileId: "pdf1", pageTexts: [],
  status: "ready", sessionCount: 0, ...over,
});

let host: HTMLDivElement, root: Root;
async function render() {
  await act(async () => root.render(<MemoryRouter><SpeakingLessonsPage /></MemoryRouter>));
}
const titles = () => Array.from(host.querySelectorAll("[data-testid=lesson-card] h3"), (n) => n.textContent);
const click = (el: Element | null) => act(() => { (el as HTMLElement).click(); });

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  mocks.items = [];
  mocks.signed.mockResolvedValue("https://img/x.png");
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.resetAllMocks(); });

it("renders cards sorted by latestClassDate desc", async () => {
  mocks.lessons = [
    lesson("Old", { latestClassDate: "2026-01-01" }),
    lesson("New", { latestClassDate: "2026-03-01" }),
    lesson("Mid", { latestClassDate: "2026-02-01" }),
  ];
  await render();
  expect(titles()).toEqual(["New", "Mid", "Old"]);
});

it("filters by category", async () => {
  mocks.lessons = [lesson("A"), lesson("B", { category: "story" })];
  await render();
  click(Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "故事") ?? null);
  expect(titles()).toEqual(["B"]);
});

it("searches titleEn case-insensitively", async () => {
  mocks.lessons = [lesson("Cindy Story"), lesson("Other")];
  await render();
  const input = host.querySelector<HTMLInputElement>("input[type=search]")!;
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "cindy"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(titles()).toEqual(["Cindy Story"]);
});

it("shows the newest ready lesson as hero linking to class", async () => {
  mocks.lessons = [
    lesson("Newest", { latestClassDate: "2026-04-01", status: "preparing" }),
    lesson("ReadyNew", { latestClassDate: "2026-03-01" }),
    lesson("ReadyOld", { latestClassDate: "2026-02-01" }),
  ];
  await render();
  const hero = host.querySelector("[data-testid=hero]")!;
  expect(hero.textContent).toContain("ReadyNew");
  expect(hero.querySelector("a[href='/speaking/ReadyNew/class']")).not.toBeNull();
});

it("retries a failed card via reprepare when there is no upload item", async () => {
  mocks.lessons = [lesson("Bad", { status: "failed" })];
  await render();
  click(host.querySelector("[data-testid=lesson-card] button"));
  expect(mocks.reprepare).toHaveBeenCalledWith("Bad");
});

it("retries via retry(fileName) when an upload item matches", async () => {
  mocks.lessons = [lesson("Bad", { status: "failed" })];
  mocks.items = [{ fileName: "Bad.pdf", lessonId: "Bad", state: "failed" }];
  await render();
  click(host.querySelector("[data-testid=lesson-card] button"));
  expect(mocks.retry).toHaveBeenCalledWith("Bad.pdf");
});

it("offers retry on a card stuck in preparing with no upload running in this tab", async () => {
  mocks.lessons = [lesson("Stuck", { status: "preparing" })];
  await render();
  click(host.querySelector("[data-testid=lesson-card] button"));
  expect(mocks.reprepare).toHaveBeenCalledWith("Stuck");
});

it("does not offer retry while this tab is still preparing the lesson", async () => {
  mocks.lessons = [lesson("Busy", { status: "preparing" })];
  mocks.items = [{ fileName: "Busy", lessonId: "Busy", state: "preparing" }];
  await render();
  expect(host.querySelector("[data-testid=lesson-card] button")).toBeNull();
});

it("shows speaking time on the card the same way as the results page", async () => {
  mocks.lessons = [
    lesson("Short", { sessionCount: 1, lastSession: { sessionId: "s", endedAt: new Date(), studentSpeakingSec: 42 } }),
  ];
  await render();
  expect(host.textContent).toContain("42 秒");
});

it("enqueues all selected files", async () => {
  mocks.lessons = [];
  await render();
  const input = host.querySelector<HTMLInputElement>("input[type=file]")!;
  const files = [new File(["a"], "a.pdf", { type: "application/pdf" }), new File(["b"], "b.pdf", { type: "application/pdf" })];
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(mocks.enqueue).toHaveBeenCalledWith(files);
});

it("shows the empty state", async () => {
  mocks.lessons = [];
  await render();
  expect(host.textContent).toContain("還沒有課程");
});

async function pick(input: HTMLInputElement, names: string[]) {
  const files = names.map((n) => new File(["x"], n));
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
}

it("imports only main PDFs from a folder, newest first, and says how many were skipped", async () => {
  mocks.lessons = [];
  await render();
  const input = host.querySelector<HTMLInputElement>("input[webkitdirectory]")!;
  await pick(input, ["20260101_1900_1_A.pdf", "20260101_1900_1_A_複習.pdf", "20260101_1900_1_A_預習.mp4", "20260202_1900_2_B.pdf"]);
  expect(mocks.enqueue.mock.calls[0][0].map((f: File) => f.name)).toEqual(["20260202_1900_2_B.pdf", "20260101_1900_1_A.pdf"]);
  expect(host.textContent).toContain("已略過 2 個檔案");
});

it("does not enqueue anything when only review sheets are picked", async () => {
  mocks.lessons = [];
  await render();
  await pick(host.querySelector<HTMLInputElement>("input[accept]")!, ["20260101_1900_1_A_複習.pdf"]);
  expect(mocks.enqueue).not.toHaveBeenCalled();
  expect(host.textContent).toContain("已略過 1 個檔案");
});

/** Dispatches a drag event carrying files, as the browser does for a drop from the desktop. */
async function drag(type: string, entries: unknown[] = [], types = ["Files"]) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { relatedTarget: null, dataTransfer: { types, items: entries.map((entry) => entry instanceof File
    ? { webkitGetAsEntry: (): null => null, getAsFile: () => entry }
    : { webkitGetAsEntry: (): unknown => entry }) } });
  await act(async () => { window.dispatchEvent(event); });
  return event.defaultPrevented;
}
const fileEntry = (name: string) => ({ isFile: true, file: (done: (file: File) => void) => done(new File([""], name)) });
const folderEntry = (...batches: unknown[][]) => ({
  isFile: false, createReader: () => ({ readEntries: (done: (entries: unknown[]) => void) => done(batches.shift() ?? []) }),
});

it("imports dropped PDFs and whole folders, newest first", async () => {
  mocks.lessons = [];
  await render();
  expect(await drag("dragover")).toBe(true);
  expect(host.textContent).toContain("放開就能匯入");
  await drag("drop", [
    new File([""], "20260101_1900_1_A.pdf"),
    folderEntry([fileEntry("20260303_1900_3_C.pdf")], [fileEntry("20260303_1900_3_C_複習.pdf"), folderEntry([fileEntry("20260202_1900_2_B.pdf")])]),
  ]);
  expect(host.textContent).not.toContain("放開就能匯入");
  expect(mocks.enqueue.mock.calls[0][0].map((f: File) => f.name))
    .toEqual(["20260303_1900_3_C.pdf", "20260202_1900_2_B.pdf", "20260101_1900_1_A.pdf"]);
  expect(host.textContent).toContain("已略過 1 個檔案");
});

it("leaves dragged text alone and reports files that cannot be read", async () => {
  mocks.lessons = [];
  await render();
  expect(await drag("dragover", [], ["text/plain"])).toBe(false);
  await drag("dragover");
  await drag("dragleave");
  expect(host.textContent).not.toContain("放開就能匯入");
  await drag("drop", [{ isFile: true, file: (_: unknown, fail: (e: Error) => void) => fail(new Error("gone")) }]);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("無法讀取拖曳的檔案");
  expect(mocks.enqueue).not.toHaveBeenCalled();
});

it("downloads only cloud files that are not lessons yet", async () => {
  mocks.lessons = [];
  await render();
  const [a, b, review] = ["A.pdf", "B.pdf", "A_複習.pdf"].map((name) => ({ name }));
  mocks.setAside.mockResolvedValue({ wanted: [b], imported: 1 });
  let wanted: unknown;
  await act(async () => { wanted = await mocks.cloud!.choose([a, b, review]); });
  expect(mocks.setAside).toHaveBeenCalledWith([a, b]);
  expect(wanted).toEqual([b]);
  expect(host.textContent).toContain("已略過 1 個匯入過的檔案");
  expect(host.textContent).toContain("已略過 1 個檔案");
});

it("marks files that were there already, and asks about ones that differ", async () => {
  mocks.lessons = [];
  mocks.items = [
    { fileName: "a.pdf", state: "done", existing: true }, { fileName: "b.pdf", state: "done", differs: true },
    ...["c", "d", "e", "f"].map((fileName) => ({ fileName, state: "done" })),
  ];
  await render();
  expect(host.textContent).toContain("1 個已經有了");
  expect(host.textContent).toContain("b.pdf");
  expect(host.textContent).not.toContain("a.pdf");
  const press = (text: string) => click(Array.from(host.querySelectorAll("button")).find((el) => el.textContent === text) ?? null);
  press("取代舊的");
  press("另存一堂");
  expect(mocks.resolveDifferent.mock.calls).toEqual([["b.pdf", "replace"], ["b.pdf", "copy"]]);
  mocks.items = [{ fileName: "a.pdf", state: "done", existing: true }];
  await render();
  expect(host.textContent).toContain("a.pdf已經有了");
});

it("reloads the list once when the queue is finished, not after every file", async () => {
  mocks.lessons = [];
  mocks.items = [{ fileName: "a", state: "done" }, { fileName: "b", state: "uploading" }];
  await render();
  expect(mocks.refresh).not.toHaveBeenCalled();
  mocks.items = [{ fileName: "a", state: "done" }, { fileName: "b", state: "done" }];
  await render();
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
});

it("summarises a large import and lists only running and failed files", async () => {
  mocks.lessons = [];
  mocks.items = [
    ...Array.from({ length: 8 }, (_, i) => ({ fileName: `done${i}`, state: "done" })),
    { fileName: "bad", state: "failed" }, { fileName: "now", state: "uploading" }, { fileName: "later", state: "queued" },
  ];
  await render();
  expect(host.textContent).toContain("已處理 9 / 11，失敗 1");
  expect(Array.from(host.querySelectorAll("li span.truncate"), (n) => n.textContent)).toEqual(["bad", "now"]);
});

it("shows an uploaded lesson as waiting, without a retry button", async () => {
  mocks.lessons = [lesson("Fresh", { status: "uploaded" })];
  await render();
  expect(host.querySelector("[data-testid=lesson-card]")!.textContent).toContain("尚未備課");
  expect(host.querySelector("[data-testid=lesson-card] button")).toBeNull();
  expect(mocks.reprepare).not.toHaveBeenCalled();
});

it("shows the total, and how many match when filtered", async () => {
  mocks.lessons = [lesson("A"), lesson("B", { category: "story" }), lesson("C")];
  await render();
  const count = () => host.querySelector("[data-testid=lesson-count]")!.textContent;
  expect(count()).toBe("共 3 堂課");
  click(Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "故事") ?? null);
  expect(count()).toBe("符合 1 堂，共 3 堂課");
});

const button = (text: string) => Array.from(host.querySelectorAll("button")).find((b) => b.textContent === text) ?? null;
const boxes = () => Array.from(host.querySelectorAll<HTMLInputElement>("[data-testid=lesson-card] input"));
const confirmDelete = async () => {
  click(host.querySelector("[role=toolbar] .btn-error"));
  await act(async () => host.querySelector<HTMLButtonElement>("dialog .btn-error")!.click());
};
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

it("deletes the chosen lessons and keeps those that failed selected", async () => {
  mocks.lessons = [lesson("A"), lesson("B"), lesson("C")];
  mocks.deleteLesson.mockImplementation(async (id: string) => { if (id === "B") throw new Error("offline"); });
  mocks.refresh.mockImplementation(async () => { mocks.lessons = [lesson("B"), lesson("C")]; });
  await render();
  click(button("選取"));
  expect(host.querySelector("[data-testid=lesson-card] a")).toBeNull();
  click(boxes()[0]);
  click(boxes()[1]);
  await confirmDelete();
  expect(mocks.deleteLesson.mock.calls).toEqual([["A"], ["B"]]);
  expect(host.querySelector("dialog [role=alert]")?.textContent).toContain("1 堂無法刪除");
  expect(boxes().map((box) => box.checked)).toEqual([true, false]);

  mocks.deleteLesson.mockResolvedValue(undefined);
  await act(async () => host.querySelector<HTMLButtonElement>("dialog .btn-error")!.click());
  expect(mocks.deleteLesson).toHaveBeenLastCalledWith("B");
  expect(host.querySelector("[role=toolbar]")).toBeNull();
  expect(host.querySelector("dialog")!.open).toBe(false);
});

it("never deletes lessons hidden by a filter or still uploading", async () => {
  mocks.lessons = [lesson("A"), lesson("B", { category: "story" }), lesson("Busy", { category: "story" })];
  mocks.items = [{ fileName: "Busy.pdf", lessonId: "Busy", state: "uploading" }];
  mocks.deleteLesson.mockResolvedValue(undefined);
  await render();
  click(button("選取"));
  click(button("全選"));
  click(button("故事"));
  expect(host.querySelector("[role=toolbar] [role=status]")?.textContent).toBe("已選 1 堂");
  expect(boxes()[1].disabled).toBe(true);
  await confirmDelete();
  expect(mocks.deleteLesson.mock.calls).toEqual([["B"]]);
});
