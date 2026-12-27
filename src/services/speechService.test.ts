import { beforeEach, expect, it, vi } from "vitest";
import { createSpeech, duplicateSpeech, listSpeeches, updateSpeechTitle } from "./speechService";

const store = vi.hoisted(() => ({
  addDoc: vi.fn(),
  updateDoc: vi.fn(),
  getDocs: vi.fn(),
}));
vi.mock("../utils/firebaseUtil", () => ({ db: {} }));
vi.mock("../utils/firestore", () => ({
  ...store,
  collection: vi.fn((_, name) => name),
  doc: vi.fn((_, ...path) => path.join("/")),
  where: vi.fn((...args) => args),
  orderBy: vi.fn((...args) => args),
  query: vi.fn((...args) => args),
  Timestamp: { now: () => ({ toDate: () => new Date(0) }) },
}));

beforeEach(() => {
  vi.resetAllMocks();
  store.addDoc.mockResolvedValue({ id: "copy" });
  store.getDocs.mockResolvedValue({ empty: true, docs: [] });
});

it("saves only the trimmed title and the update time", async () => {
  await updateSpeechTitle("a", "  My Title  ");
  expect(store.updateDoc).toHaveBeenCalledWith(
    "speeches/a",
    { title: "My Title", updatedAt: expect.anything() },
  );
});

it("copies the title when duplicating a speech", async () => {
  const copy = await duplicateSpeech("reader", "a", "Copy", "My Title");
  expect(store.addDoc.mock.calls[0][1]).toMatchObject({ name: "Copy", title: "My Title" });
  expect(copy.title).toBe("My Title");
});

it("creates new speeches without a title field", async () => {
  const speech = await createSpeech("reader", "Draft");
  expect(store.addDoc.mock.calls[0][1]).not.toHaveProperty("title");
  expect(speech).not.toHaveProperty("title");
});

it("loads saved titles and treats blank ones as unset", async () => {
  const row = (id: string, title?: unknown) => ({
    id, data: () => ({ userId: "reader", name: id, title }),
  });
  store.getDocs.mockResolvedValue({
    docs: [row("a", " My Title "), row("b", "  "), row("c"), row("d", 7)],
  });
  const speeches = await listSpeeches("reader");
  expect(speeches.map((speech) => speech.title)).toEqual(["My Title", undefined, undefined, undefined]);
});
