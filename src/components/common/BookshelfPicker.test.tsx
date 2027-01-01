import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BookshelfPicker } from "./BookshelfPicker";

const files = vi.hoisted(() => ({ listPdfFiles: vi.fn(), openPdfFile: vi.fn(), deletePdfFile: vi.fn() }));
const lessons = vi.hoisted(() => ({ listLessons: vi.fn() }));
vi.mock("../../services/pdfFileService", () => files);
vi.mock("../../services/speakingLessonService", () => lessons);
vi.mock("../../hooks/useCoverUrls", () => ({ useCoverUrls: () => ({}) }));

let root: Root;
let host: HTMLElement;
const onPick = vi.fn();
const entry = (name: string) => ({ id: name, name, size: 1024 * 1024, usedAt: new Date() });
const button = (text: string) => Array.from(host.querySelectorAll("button"))
  .find((b) => b.textContent!.includes(text) || b.getAttribute("aria-label")?.includes(text))!;
const press = (text: string) => act(async () => button(text).click());

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.resetAllMocks();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  files.listPdfFiles.mockResolvedValue([entry("a.pdf"), entry("b.pdf"), entry("kept")]);
  lessons.listLessons.mockResolvedValue([
    { id: "l1", titleEn: "Cindy", titleZh: "寵物", pageCount: 9, sourceFileName: "cindy.pdf", pdfFileId: "kept" },
  ]);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root.render(<BookshelfPicker className="" onPick={onPick} />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});

it("only loads the list when opened, and hands over the chosen file after a failed try", async () => {
  expect(files.listPdfFiles).not.toHaveBeenCalled();
  await press("書櫃");
  files.openPdfFile.mockRejectedValueOnce(new Error("offline"));
  await press("a.pdf");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("無法開啟");
  const file = new File(["x"], "a.pdf");
  files.openPdfFile.mockResolvedValueOnce(file);
  await press("a.pdf");
  expect(onPick).toHaveBeenCalledExactlyOnceWith(file, undefined);
  expect(host.querySelector("dialog")).toBeNull();
});

it("ignores a download that finishes after the dialog was closed", async () => {
  let finish!: (file: File) => void;
  files.openPdfFile.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  await press("書櫃");
  await press("a.pdf");
  act(() => host.querySelector("dialog")!.click());
  await act(async () => finish(new File(["x"], "a.pdf")));
  expect(onPick).not.toHaveBeenCalled();
});

it("deletes only after confirmation", async () => {
  await press("書櫃");
  await press("刪除「a.pdf」");
  expect(files.deletePdfFile).not.toHaveBeenCalled();
  await act(async () => host.querySelector<HTMLButtonElement>(".btn-error")!.click());
  expect(files.deletePdfFile).toHaveBeenCalledWith("a.pdf");
  expect(button("a.pdf")).toBeUndefined();
  expect(button("b.pdf")).toBeDefined();
});

it("lists every lesson as a book, without repeating its original PDF", async () => {
  await press("書櫃");
  expect(button("kept")).toBeUndefined();
  const file = new File(["x"], "cindy.pdf");
  files.openPdfFile.mockResolvedValueOnce(file);
  await press("Cindy");
  expect(files.openPdfFile).toHaveBeenLastCalledWith({ id: "kept", name: "cindy.pdf" });
  expect(onPick).toHaveBeenCalledWith(file, "l1");
});
