import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSpeechDemo, speechExcerpts } from "./speechDemo";

const mocks = vi.hoisted(() => ({
  getFullSpeechText: vi.fn(), apiFetch: vi.fn(),
  ttsCache: { get: vi.fn(), set: vi.fn(), getCacheKey: vi.fn() },
}));
vi.mock("./sentencePracticeService", () => mocks);
vi.mock("../utils/apiUtil", () => mocks);
vi.mock("./ttsCache", () => mocks);

const postMessage = vi.fn();
const terminate = vi.fn();
const first = "Imagine this. ".repeat(21).trim();
const last = "Would you try it?";
beforeEach(() => {
  vi.resetAllMocks();
  mocks.getFullSpeechText.mockResolvedValue(first + "\n" + last);
  vi.stubGlobal("Worker", class {
    onmessage!: (event: { data: Blob }) => void;
    terminate = terminate;
    postMessage(parts: Blob[]) {
      postMessage(parts);
      this.onmessage({ data: new Blob(["audio"], { type: "audio/mpeg" }) });
    }
  });
});
afterEach(() => vi.unstubAllGlobals());

it("groups full sentences and preserves long speeches and oversized tokens", () => {
  const text = Array.from({ length: 70 }, (_, i) => `Sentence ${i} goes here.`);
  const parts = speechExcerpts(text.join("\n"));
  expect(parts.join(" ")).toBe(text.join(" "));
  expect(parts.every(part => part.endsWith(".") && part.length <= 300)).toBe(true);
  const long = "a".repeat(299) + "😀".repeat(500);
  expect(speechExcerpts(long).join("")).toBe(long);
  expect(speechExcerpts("Word ".repeat(100)).map(p => p.split(" ").length)).toEqual([48, 48, 4]);
});

it("combines the entire saved speech in order, independently of sentence playback", async () => {
  const progress = vi.fn();
  const parts = [new Blob(["one"]), new Blob(["two"])];
  mocks.ttsCache.get.mockResolvedValueOnce(parts[0]).mockResolvedValueOnce(parts[1]);
  const audio = await createSpeechDemo("u", "s", new AbortController().signal, progress);
  expect(mocks.getFullSpeechText).toHaveBeenCalledWith("u", "s");
  expect(mocks.ttsCache.getCacheKey).toHaveBeenCalledWith(last, 1, "openai", expect.stringContaining("competition"));
  expect(mocks.apiFetch).not.toHaveBeenCalled();
  expect(postMessage).toHaveBeenCalledWith(parts);
  expect(terminate).toHaveBeenCalledOnce();
  expect(audio.type).toBe("audio/mpeg");
  expect(progress.mock.calls).toEqual([[0, 2], [1, 2], [2, 2]]);
});

it("uses authenticated competition synthesis and discards partial results on failure", async () => {
  mocks.ttsCache.get.mockResolvedValueOnce(new Blob(["cached"]));
  mocks.apiFetch.mockResolvedValueOnce(Response.json({ detail: "Denied" }, { status: 403 }));
  const { signal } = new AbortController();
  await expect(createSpeechDemo("u", "s", signal, vi.fn())).rejects.toThrow("Denied");
  expect(mocks.apiFetch).toHaveBeenCalledWith(expect.stringContaining("/api/openai/speech"), expect.objectContaining({
    body: JSON.stringify({ text: last, style: "competition" }),
    includeAuthToken: true, includeAppCheckToken: true, signal,
  }));
  expect(postMessage).not.toHaveBeenCalled();
});

it("stops before the next request on cancellation", async () => {
  const controller = new AbortController();
  mocks.ttsCache.get.mockResolvedValue(new Blob(["cached"]));
  await expect(createSpeechDemo("u", "s", controller.signal, done => {
    if (done === 1) controller.abort();
  })).rejects.toMatchObject({ name: "AbortError" });
  expect(mocks.apiFetch).not.toHaveBeenCalled();
  expect(postMessage).not.toHaveBeenCalled();
});

it("never caches or encodes invalid WAV data", async () => {
  mocks.apiFetch.mockResolvedValue(new Response(new Blob(["broken"], { type: "audio/wav" })));
  await expect(createSpeechDemo("u", "s", new AbortController().signal, vi.fn())).rejects.toThrow("Invalid speech audio");
  expect(mocks.ttsCache.set).not.toHaveBeenCalled();
  expect(postMessage).not.toHaveBeenCalled();
});
