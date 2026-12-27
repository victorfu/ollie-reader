import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSpeechDemo, getPracticeAudio, getSentenceDemo, speechExcerpts } from "./speechDemo";

const mocks = vi.hoisted(() => ({
  readDemo: vi.fn(), saveDemo: vi.fn(), demoPath: vi.fn(), DEMO_PROFILE: { natural: "natural:marin:v1", competition: "competition:marin:v2", dramatic: "dramatic:marin:v1" },
  getFullSpeechText: vi.fn(), apiFetch: vi.fn(),
  ttsCache: { get: vi.fn(), set: vi.fn(), getCacheKey: vi.fn() },
}));
vi.mock("./sentencePracticeService", () => mocks);
vi.mock("../utils/apiUtil", () => mocks);
vi.mock("./speechDemoStorage", () => mocks);
vi.mock("./ttsCache", () => mocks);

const postMessage = vi.fn();
const terminate = vi.fn();
const first = "Imagine this. ".repeat(21).trim();
const last = "Would you try it?";
beforeEach(() => {
  vi.resetAllMocks();
  mocks.demoPath.mockResolvedValue("demo.mp3");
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
  const { audio, source } = await createSpeechDemo("u", "s", new AbortController().signal, progress);
  expect(mocks.getFullSpeechText).toHaveBeenCalledWith("u", "s");
  expect(mocks.ttsCache.getCacheKey).toHaveBeenCalledWith(last, 1, "openai", expect.stringContaining("competition"));
  expect(mocks.apiFetch).not.toHaveBeenCalled();
  expect(postMessage).toHaveBeenCalledWith(parts);
  expect(terminate).toHaveBeenCalledOnce();
  expect(source).toBe("saved");
  expect(mocks.saveDemo).toHaveBeenCalledWith("demo.mp3", audio, false);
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

it("plays the cloud MP3 before looking up local fragments or paying for synthesis", async () => {
  const audio = new Blob(["saved"], { type: "audio/mpeg" });
  mocks.readDemo.mockResolvedValue(audio);
  const result = await createSpeechDemo("u", "s", new AbortController().signal, vi.fn());
  expect(result).toEqual({ text: first + "\n" + last, audio, source: "cloud" });
  expect(mocks.ttsCache.get).not.toHaveBeenCalled();
  expect(mocks.apiFetch).not.toHaveBeenCalled();
  expect(postMessage).not.toHaveBeenCalled();
  expect(mocks.saveDemo).not.toHaveBeenCalled();
});

it("does not interpret an unavailable storage service as a miss", async () => {
  mocks.readDemo.mockRejectedValue(new Error("offline"));
  await expect(createSpeechDemo("u", "s", new AbortController().signal, vi.fn())).rejects.toThrow("offline");
  expect(mocks.apiFetch).not.toHaveBeenCalled();
});

function wavResponse() {
  const bytes = new ArrayBuffer(46);
  const view = new DataView(bytes);
  view.setUint32(0, 0x52494646);
  view.setUint32(8, 0x57415645);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24000, true);
  view.setUint16(34, 16, true);
  view.setUint32(40, 2, true);
  return new Response(bytes, { headers: { "Content-Type": "audio/wav" } });
}

it("forces every excerpt and only replaces the object after encoding succeeds", async () => {
  mocks.apiFetch.mockImplementation(wavResponse);
  const result = await createSpeechDemo("u", "s", new AbortController().signal, vi.fn(), true);
  expect(mocks.readDemo).not.toHaveBeenCalled();
  expect(mocks.ttsCache.get).not.toHaveBeenCalled();
  expect(mocks.apiFetch).toHaveBeenCalledTimes(2);
  expect(mocks.saveDemo).toHaveBeenCalledWith("demo.mp3", result.audio, true);
});

it("preserves the previous object when regeneration fails halfway", async () => {
  mocks.apiFetch.mockImplementationOnce(wavResponse).mockRejectedValueOnce(new Error("timeout"));
  await expect(createSpeechDemo("u", "s", new AbortController().signal, vi.fn(), true)).rejects.toThrow("timeout");
  expect(mocks.saveDemo).not.toHaveBeenCalled();
});

it("retries just the upload with the original MP3", async () => {
  mocks.ttsCache.get.mockResolvedValue(new Blob(["cached"]));
  mocks.saveDemo.mockRejectedValueOnce(new Error("offline"));
  const result = await createSpeechDemo("u", "s", new AbortController().signal, vi.fn());
  expect(result.source).toBe("unsaved");
  await result.retryUpload!();
  expect(postMessage).toHaveBeenCalledOnce();
  expect(mocks.saveDemo).toHaveBeenCalledTimes(2);
  expect(mocks.saveDemo).toHaveBeenLastCalledWith("demo.mp3", result.audio, false);
});

const sentence = "The owl reads at night.";
const sentenceDemo = (text = sentence, signal = new AbortController().signal) =>
  getSentenceDemo("u", "s", text, signal);

it("returns a stored sentence demo without calling the speech API", async () => {
  const audio = new Blob(["saved"], { type: "audio/mpeg" });
  mocks.readDemo.mockResolvedValue(audio);
  const { signal } = new AbortController();
  expect(await sentenceDemo(sentence, signal)).toBe(audio);
  expect(mocks.demoPath).toHaveBeenCalledWith("u", "s", sentence, "competition");
  expect(mocks.readDemo).toHaveBeenCalledWith("demo.mp3", signal);
  expect(mocks.apiFetch).not.toHaveBeenCalled();
  expect(mocks.saveDemo).not.toHaveBeenCalled();
});

it("synthesizes a missing sentence once, then saves and returns the MP3", async () => {
  mocks.apiFetch.mockImplementation(wavResponse);
  const audio = await sentenceDemo();
  expect(mocks.apiFetch).toHaveBeenCalledOnce();
  expect(mocks.apiFetch).toHaveBeenCalledWith(expect.stringContaining("/api/openai/speech"), expect.objectContaining({
    body: JSON.stringify({ text: sentence, style: "competition" }),
  }));
  expect(postMessage).toHaveBeenCalledOnce();
  expect(audio.type).toBe("audio/mpeg");
  expect(mocks.saveDemo).toHaveBeenCalledWith("demo.mp3", audio, false);
});

it("still returns the sentence MP3 when saving it fails", async () => {
  mocks.apiFetch.mockImplementation(wavResponse);
  mocks.saveDemo.mockRejectedValue(new Error("offline"));
  expect((await sentenceDemo()).type).toBe("audio/mpeg");
});

it("never pays for a sentence when storage cannot be read", async () => {
  mocks.readDemo.mockRejectedValue(new Error("offline"));
  await expect(sentenceDemo()).rejects.toThrow("offline");
  expect(mocks.apiFetch).not.toHaveBeenCalled();
});

it("rejects a sentence over 300 characters before any network call", async () => {
  await expect(sentenceDemo("a".repeat(301))).rejects.toThrow("too long");
  expect(mocks.readDemo).not.toHaveBeenCalled();
  expect(mocks.apiFetch).not.toHaveBeenCalled();
});

it("propagates abort from a sentence demo without synthesizing", async () => {
  const controller = new AbortController();
  mocks.readDemo.mockImplementation(async () => {
    controller.abort();
    return null;
  });
  await expect(sentenceDemo(sentence, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(mocks.apiFetch).not.toHaveBeenCalled();
  expect(mocks.saveDemo).not.toHaveBeenCalled();
});

it("uses the same dramatic profile for each segment and the sentence demo", async () => {
  mocks.apiFetch.mockImplementation(wavResponse);
  const signal = new AbortController().signal;
  await createSpeechDemo("u", "s", signal, vi.fn(), true, undefined, "dramatic");
  await getSentenceDemo("u", "s", sentence, signal, "dramatic");
  expect(mocks.demoPath.mock.calls.map(call => call[3])).toEqual(["dramatic", "dramatic"]);
  expect(mocks.apiFetch.mock.calls.length).toBeGreaterThan(2);
  for (const [, options] of mocks.apiFetch.mock.calls) expect(JSON.parse(options.body).style).toBe("dramatic");
  for (const call of mocks.ttsCache.getCacheKey.mock.calls) expect(call[3]).toBe("dramatic:marin:v1:u");
});

it("uses the unstyled endpoint for a natural demo", async () => {
  mocks.apiFetch.mockImplementation(wavResponse);
  await getSentenceDemo("u", "s", sentence, new AbortController().signal, "natural");
  expect(JSON.parse(mocks.apiFetch.mock.calls[0][1].body)).toEqual({ text: sentence });
});

it("only indicates generation after both cloud and local cache misses", async () => {
  const generating = vi.fn();
  const play = () => getPracticeAudio("u", "s", sentence, new AbortController().signal, "dramatic", generating);
  mocks.readDemo.mockResolvedValueOnce(new Blob(["mp3"]));
  await play();
  mocks.ttsCache.get.mockResolvedValueOnce(new Blob(["wav"]));
  await play();
  expect(generating).not.toHaveBeenCalled();
  expect(mocks.apiFetch).not.toHaveBeenCalled();
  mocks.apiFetch.mockImplementation(wavResponse);
  await play();
  expect(generating).toHaveBeenCalledOnce();
  expect(mocks.apiFetch).toHaveBeenCalledOnce();
});
