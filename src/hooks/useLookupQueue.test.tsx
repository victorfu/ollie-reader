import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLookupQueue } from "./useLookupQueue";
import type { VocabularyWord } from "../types/vocabulary";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const word = { word: "replies", definitions: [], examples: [], tags: [] } as unknown as VocabularyWord;
const lookup = vi.fn();
let queue: ReturnType<typeof useLookupQueue>;
let root: Root;

function Probe({ onQueue }: { onQueue: (value: typeof queue) => void }) {
  onQueue(useLookupQueue(lookup, () => ""));
  return null;
}

beforeEach(() => {
  lookup.mockReset();
  root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe onQueue={(value) => { queue = value; }} />));
});
afterEach(() => act(() => root.unmount()));

it("shows a quick meaning until the full entry arrives", async () => {
  let finish!: (value: unknown) => void;
  lookup.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  await act(async () => { queue.startLookup("replies", undefined, async () => "回覆"); });
  expect(queue.lookups[0]).toMatchObject({ status: "loading", quickMeaning: "回覆" });
  await act(async () => finish({ success: true, existingWord: word, isNew: true }));
  expect(queue.lookups[0]).toMatchObject({ status: "success", isNew: true, vocabularyWord: word });
});

it("ignores a quick meaning that arrives after the full entry", async () => {
  let quick!: (value: string) => void;
  lookup.mockResolvedValue({ success: true, existingWord: word, isNew: false });
  await act(async () => {
    queue.startLookup("replies", undefined, () => new Promise((resolve) => { quick = resolve; }));
  });
  await act(async () => quick("回覆"));
  expect(queue.lookups[0].status).toBe("success");
  expect(queue.lookups[0].quickMeaning).toBeUndefined();
});

it("cancels the request when a running lookup is dismissed", async () => {
  lookup.mockReturnValue(new Promise(() => {}));
  await act(async () => { queue.startLookup("replies"); });
  const signal = lookup.mock.calls[0][2] as AbortSignal;
  act(() => queue.dismissLookup(queue.lookups[0].id));
  expect(signal.aborted).toBe(true);
  expect(queue.lookups).toHaveLength(0);
});
