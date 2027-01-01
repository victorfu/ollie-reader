import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { UploadItem } from "../../hooks/useLessonUpload";
import { SaveToSpeakingButton } from "./SaveToSpeakingButton";

const upload = vi.hoisted(() => ({ items: [] as unknown[], enqueue: vi.fn() }));
vi.mock("../../hooks/useLessonUpload", () => ({ useLessonUpload: () => upload }));

let root: Root;
let host: HTMLElement;
const notify = vi.fn();
const pdf = (name = "story.pdf") => new File(["%PDF"], name, { type: "application/pdf" });
const render = (file: File, ...items: UploadItem[]) => {
  upload.items = items;
  act(() => root.render(<MemoryRouter><SaveToSpeakingButton file={file} onNotify={notify} /></MemoryRouter>));
};
const button = () => host.querySelector("button")!;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

it("saves the open PDF, shows progress, then links to the lesson", () => {
  const file = pdf();
  render(file);
  act(() => button().click());
  expect(upload.enqueue).toHaveBeenCalledWith([file], "copy");
  render(file, { fileName: "story.pdf", state: "uploading" });
  expect(button().disabled).toBe(true);
  expect(button().getAttribute("aria-label")).toBe("上傳中");
  const done: UploadItem = { fileName: "story.pdf", state: "done", lessonId: "story" };
  render(file, done);
  expect(host.querySelector("a")?.getAttribute("href")).toBe("/speaking/story");
  render(file, { ...done });
  expect(notify).toHaveBeenCalledOnce();
  expect(notify.mock.calls[0][1]).toBe("success");
  // Another PDF with the same name has not been saved.
  render(pdf(), done);
  expect(button().getAttribute("aria-label")).toBe("存到書櫃");
});

it("says when the lesson already exists, and explains a failure that can be retried", () => {
  const file = pdf();
  render(file);
  act(() => button().click());
  render(file, { fileName: "story.pdf", state: "failed", error: "超過 40 頁" });
  expect(notify).toHaveBeenLastCalledWith(expect.stringContaining("超過 40 頁"), "error", 6000);
  act(() => button().click());
  expect(upload.enqueue).toHaveBeenCalledTimes(2);
  render(file, { fileName: "story.pdf", state: "done", lessonId: "story", existing: true });
  expect(notify).toHaveBeenLastCalledWith(expect.stringContaining("已有"), "info");
});

it("links straight to the lesson a book was opened from", () => {
  act(() => root.render(<MemoryRouter><SaveToSpeakingButton file={pdf()} lessonId="l1" onNotify={notify} /></MemoryRouter>));
  expect(host.querySelector("a")?.getAttribute("href")).toBe("/speaking/l1");
});

it("does not save a review sheet over its lesson", () => {
  render(pdf("Lv5 NCL A5 Unit 3_複習.pdf"));
  act(() => button().click());
  expect(upload.enqueue).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalledOnce();
});
