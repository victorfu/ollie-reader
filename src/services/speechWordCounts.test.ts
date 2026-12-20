import { expect, it, vi } from "vitest";
import { watchSpeechWordCounts } from "./speechService";

const listen = vi.hoisted(() => vi.fn());
vi.mock("../utils/firebaseUtil", () => ({ db: {} }));
vi.mock("../utils/firestore", () => ({
  collection: vi.fn((_, name) => name),
  where: vi.fn((...args) => args),
  query: vi.fn((...args) => args),
  onSnapshot: listen,
}));

it("counts complete versions separately and updates after edits and clears", () => {
  const receive = vi.fn();
  const unsubscribe = vi.fn();
  listen.mockReturnValue(unsubscribe);
  expect(watchSpeechWordCounts("reader", receive)).toBe(unsubscribe);
  const [query, , update] = listen.mock.calls[0];
  expect(query).toEqual(["sentencePractice", ["userId", "==", "reader"]]);
  const row = (speechId: string, english: string) => ({
    data: () => ({ speechId, english, chinese: "Ignore this translation" }),
  });
  const docs = Array.from({ length: 51 }, () => row("a", "I’m here!"));
  docs.push(row("b", "Don't give up."));
  update({ metadata: { fromCache: true }, docs: docs.slice(0, 1) });
  expect(receive).not.toHaveBeenCalled();
  update({ metadata: { fromCache: false }, docs });
  expect(receive).toHaveBeenLastCalledWith(new Map([["a", 102], ["b", 3]]));
  update({ metadata: { fromCache: false }, docs: [row("b", "Hello!")] });
  expect(receive).toHaveBeenLastCalledWith(new Map([["b", 1]]));
});
