import { beforeEach, expect, it, vi } from "vitest";
import type { BookMark } from "../types/bookMark";

const m = vi.hoisted(() => ({
  getDocs: vi.fn(), setDoc: vi.fn(), onSnapshot: vi.fn(),
}));
vi.mock("../utils/firestore", () => ({
  ...m, doc: (_db: unknown, ...path: string[]) => path.join("/"), collection: vi.fn(), query: vi.fn(), where: vi.fn(),
  deleteDoc: vi.fn(), deleteField: () => "DELETED",
}));
vi.mock("../utils/firebaseUtil", () => ({ auth: { currentUser: { uid: "u" } }, db: {} }));
import { deleteBookMark, saveBookMark, watchBookMarks } from "./bookMarkService";

const stored = { color: "pink" as const, rects: [0, 0, 1, 1], text: "hi", note: "", createdAt: 1 };
const mark: BookMark = { id: "m1", page: 3, ...stored };

beforeEach(() => vi.resetAllMocks());

it("writes only the mark that changed", async () => {
  await saveBookMark("u", "b", mark);
  await deleteBookMark("u", "b", mark);
  expect(m.setDoc.mock.calls).toEqual([
    ["users/u/bookMarks/b_3", { bookId: "b", page: 3, marks: { m1: stored } }, { merge: true }],
    ["users/u/bookMarks/b_3", { bookId: "b", page: 3, marks: { m1: "DELETED" } }, { merge: true }],
  ]);
});

it("reports marks in reading order, and whether they are still unsaved", () => {
  const onChange = vi.fn();
  watchBookMarks("u", "b", onChange, vi.fn());
  m.onSnapshot.mock.calls[0][2]({
    metadata: { hasPendingWrites: true },
    docs: [
      { data: () => ({ page: 3, marks: { m1: stored } }) },
      { data: () => ({ page: 1, marks: { m3: { ...stored, createdAt: 9 }, m2: stored } }) },
    ],
  });
  expect(onChange.mock.calls[0][0].map((x: BookMark) => x.id)).toEqual(["m2", "m3", "m1"]);
  expect(onChange.mock.calls[0][1]).toBe(true);
});
