import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BookMark } from "../types/bookMark";

const m = vi.hoisted(() => ({
  sha256Hex: vi.fn(), watchBookMarks: vi.fn(), saveBookMark: vi.fn(), deleteBookMark: vi.fn(),
}));
vi.mock("../services/bookMarkService", () => m);
vi.mock("../utils/sha256", () => ({ sha256Hex: m.sha256Hex }));
import { useBookMarks } from "./useBookMarks";

const mark = { id: "a" } as BookMark;
const onError = vi.fn();
let latest: ReturnType<typeof useBookMarks>;
let root: Root;
function Probe({ file, uid, onRender }: { file: File; uid: string; onRender: (value: typeof latest) => void }) {
  onRender(useBookMarks(file, uid, onError));
  return null;
}
const first = new File(["1"], "1.pdf");
const open = (file: File, uid = "u") => act(async () => root.render(<Probe file={file} uid={uid} onRender={(value) => { latest = value; }} />));
const emit = (call: number, marks: BookMark[], unsaved = false) =>
  act(() => m.watchBookMarks.mock.calls[call][2](marks, unsaved));

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.resetAllMocks();
  m.sha256Hex.mockImplementation(async (file: File) => `id-${file.name}`);
  m.watchBookMarks.mockReturnValue(vi.fn());
  root = createRoot(document.createElement("div"));
});
afterEach(() => { act(() => root.unmount()); vi.useRealTimers(); });

it("never shows one PDF's or account's marks on another", async () => {
  await open(first);
  emit(0, [mark]);
  expect(latest).toMatchObject({ ready: true, marks: [mark] });
  await open(new File(["2"], "2.pdf"));
  expect(latest).toMatchObject({ ready: false, marks: [] });
  emit(0, [mark]);
  expect(latest.marks).toEqual([]);
  await open(first, "other");
  expect(latest.marks).toEqual([]);
});

it("mentions unsaved marks only when saving takes long", async () => {
  await open(first);
  vi.useFakeTimers();
  emit(0, [mark], true);
  expect(latest.unsaved).toBe(false);
  act(() => vi.advanceTimersByTime(2000));
  expect(latest.unsaved).toBe(true);
  emit(0, [mark]);
  expect(latest.unsaved).toBe(false);
});

it("saves to the open book and reports failures", async () => {
  await open(first);
  emit(0, []);
  m.saveBookMark.mockRejectedValue(new Error("denied"));
  await act(async () => latest.save(mark));
  expect(m.saveBookMark).toHaveBeenCalledWith("u", "id-1.pdf", mark);
  expect(onError).toHaveBeenCalledWith("save");
});
