import { Blob as NodeBlob } from "node:buffer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSpeechDemo, hasSpeechDemo, getPracticeAudio, getSentenceDemo, speechExcerpts } from "./speechDemo";

const mocks = vi.hoisted(() => ({
  hasDemo: vi.fn(), readDemo: vi.fn(), saveDemo: vi.fn(), demoPath: vi.fn(), DEMO_PROFILE: { natural: "natural:marin:v1", competition: "competition:marin:v2", dramatic: "dramatic:marin:v1" },
  getAllSpeechSentences: vi.fn(), getFullSpeechText: vi.fn(), apiFetch: vi.fn(),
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
  vi.stubGlobal("Blob", NodeBlob);
  const files = new Map<string, Response>();
  vi.stubGlobal("caches", { open: async () => ({
    put: (key: string, response: Response) => files.set(key, response),
    match: (key: string) => files.get(key)?.clone(),
    delete: (key: string | Request) => files.delete(typeof key === "string" ? key : key.url),
    keys: () => Array.from(files.keys()).map(url => ({ url })),
  }) });
  mocks.demoPath.mockImplementation(async (uid, id, text, style) =>
    uid === "u" && id === "s" && style === "competition" && (text === first + "\n" + last || text === sentence)
      ? "demo.mp3" : JSON.stringify([uid, id, text, style]));
  mocks.getFullSpeechText.mockResolvedValue(first + "\n" + last);
  mocks.getAllSpeechSentences.mockResolvedValue([{ english: first }, { english: last }]);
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
  expect(mocks.getAllSpeechSentences).toHaveBeenCalledWith("u", "s");
  expect(mocks.ttsCache.getCacheKey).toHaveBeenCalledWith(last, 1, "openai", expect.stringContaining("competition"));
  expect(mocks.apiFetch).not.toHaveBeenCalled();
  expect(postMessage.mock.calls).toEqual([[[parts[0]]], [[parts[1]]]]);
  expect(terminate).toHaveBeenCalledTimes(2);
  expect(source).toBe("saved");
  expect(mocks.saveDemo).toHaveBeenCalledWith("demo.mp3", audio, false);
  expect(audio.type).toBe("audio/mpeg");
  expect(progress.mock.calls).toEqual([[0, 2, "assembling"], [1, 2, "assembling"], [2, 2, "encoding"]]);
});

it("uses authenticated competition synthesis and keeps completed sentences but never publishes an incomplete script", async () => {
  mocks.ttsCache.get.mockResolvedValueOnce(new Blob(["cached"]));
  mocks.apiFetch.mockResolvedValueOnce(Response.json({ detail: "Denied" }, { status: 403 }));
  const { signal } = new AbortController();
  await expect(createSpeechDemo("u", "s", signal, vi.fn())).rejects.toThrow("Denied");
  expect(mocks.apiFetch).toHaveBeenCalledWith(expect.stringContaining("/api/openai/speech"), expect.objectContaining({
    body: JSON.stringify({ text: last, style: "competition" }),
    includeAuthToken: true, includeAppCheckToken: true, signal: expect.any(AbortSignal),
  }));
  expect(postMessage).toHaveBeenCalledOnce();
  expect(mocks.saveDemo.mock.calls.map(call => call[0])).not.toContain("demo.mp3");
});

it("stops before the next request on cancellation", async () => {
  const controller = new AbortController();
  mocks.ttsCache.get.mockResolvedValue(new Blob(["cached"]));
  await expect(createSpeechDemo("u", "s", controller.signal, done => {
    if (done === 1) controller.abort();
  })).rejects.toMatchObject({ name: "AbortError" });
  expect(mocks.apiFetch).not.toHaveBeenCalled();
  expect(postMessage).toHaveBeenCalledOnce();
  expect(mocks.saveDemo.mock.calls.map(call => call[0])).not.toContain("demo.mp3");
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
  mocks.saveDemo.mockImplementation(async path => { if (path === "demo.mp3") throw new Error("offline"); });
  const result = await createSpeechDemo("u", "s", new AbortController().signal, vi.fn());
  expect(result.source).toBe("unsaved");
  mocks.saveDemo.mockResolvedValue(undefined);
  await result.retryUpload!();
  expect(postMessage).toHaveBeenCalledTimes(2);
  expect(mocks.saveDemo).toHaveBeenCalledTimes(4);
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
  expect(mocks.readDemo).toHaveBeenCalledWith("demo.mp3", signal, undefined);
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
  expect(mocks.demoPath.mock.calls.map(call => call[3])).toEqual(["dramatic", "dramatic", "dramatic", "dramatic"]);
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
  const play = (text: string) => getPracticeAudio("u", "s", text, new AbortController().signal, "dramatic", generating);
  mocks.readDemo.mockResolvedValueOnce(new Blob(["mp3"]));
  await play("Cloud.");
  mocks.ttsCache.get.mockResolvedValueOnce(new Blob(["wav"]));
  await play("Local WAV.");
  expect(generating).not.toHaveBeenCalled();
  expect(mocks.apiFetch).not.toHaveBeenCalled();
  mocks.apiFetch.mockImplementation(wavResponse);
  await play("Missing.");
  expect(generating).toHaveBeenCalledOnce();
  expect(mocks.apiFetch).toHaveBeenCalledOnce();
});

const demo = (force = false, progress = vi.fn()) =>
  createSpeechDemo("u", "s", new AbortController().signal, progress, force);

it("checks availability without downloading, encoding or synthesizing", async () => {
  mocks.hasDemo.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  const signal = new AbortController().signal;
  expect(await hasSpeechDemo("u", "s", "natural", signal, "Hello")).toBe(true);
  expect(mocks.getFullSpeechText).not.toHaveBeenCalled();
  expect(await hasSpeechDemo("u", "s", "dramatic", signal)).toBe(false);
  expect(mocks.getFullSpeechText).toHaveBeenCalledOnce();
  expect(mocks.hasDemo).toHaveBeenCalledTimes(2);
  expect(mocks.readDemo).not.toHaveBeenCalled();
  expect(mocks.apiFetch).not.toHaveBeenCalled();
  expect(postMessage).not.toHaveBeenCalled();
});

it("downloads once and reuses the complete MP3 even when remote storage is unavailable", async () => {
  const audio = new Blob(["old"], { type: "audio/mpeg" });
  mocks.readDemo.mockImplementationOnce(async (_, __, downloading) => {
    downloading();
    return audio;
  }).mockRejectedValue(new Error("offline"));
  const progress = vi.fn();
  expect((await demo(false, progress)).source).toBe("cloud");
  expect(progress.mock.calls).toEqual([[0, 0, "downloading"]]);
  expect(await hasSpeechDemo("u", "s", "competition", new AbortController().signal)).toBe(true);
  expect(mocks.hasDemo).not.toHaveBeenCalled();
  expect((await demo()).source).toBe("local");
  expect(mocks.readDemo).toHaveBeenCalledOnce();
  expect(mocks.apiFetch).not.toHaveBeenCalled();
  expect(postMessage).not.toHaveBeenCalled();
});

it("serializes simultaneous plays and charges only for missing parts", async () => {
  mocks.apiFetch.mockImplementation(wavResponse);
  mocks.ttsCache.get.mockResolvedValueOnce(new Blob(["cached"]));
  const progress = vi.fn();
  const results = await Promise.all([demo(false, progress), demo(), demo()]);
  expect(results.map(r => r.source)).toEqual(["saved", "local", "local"]);
  expect(mocks.apiFetch).toHaveBeenCalledOnce();
  expect(progress.mock.calls.filter(row => row[2] === "generating")).toEqual([[1, 2, "generating"]]);
  expect(postMessage).toHaveBeenCalledTimes(2);
});

it("reopens a failed upload without new synthesis and retries just the MP3", async () => {
  mocks.apiFetch.mockImplementation(wavResponse);
  mocks.saveDemo.mockImplementation(async path => { if (path === "demo.mp3") throw new Error("offline"); });
  expect((await demo()).source).toBe("unsaved");
  const reopened = await demo();
  expect(reopened.source).toBe("unsaved");
  mocks.saveDemo.mockResolvedValue(undefined);
  await reopened.retryUpload!();
  expect((await demo()).source).toBe("local");
  expect(mocks.apiFetch).toHaveBeenCalledTimes(2);
  expect(mocks.saveDemo).toHaveBeenCalledTimes(4);
  expect(postMessage).toHaveBeenCalledTimes(2);
});

it("only replaces the local MP3 after successful forced encoding", async () => {
  mocks.readDemo.mockResolvedValue(new Blob(["old"], { type: "audio/mpeg" }));
  await demo();
  mocks.apiFetch.mockRejectedValueOnce(new Error("error")).mockImplementation(wavResponse);
  await expect(demo(true)).rejects.toThrow("error");
  expect(await (await demo()).audio.text()).toBe("old");
  await demo(true);
  expect(await (await demo()).audio.text()).toBe("audioaudio");
  expect(mocks.apiFetch).toHaveBeenCalledTimes(3);
  expect(mocks.saveDemo).toHaveBeenCalledTimes(3);
});

it.each(["natural", "competition", "dramatic"] as const)("shares %s clips across all three entry points and repeated lines", async style => {
  mocks.apiFetch.mockImplementation(wavResponse);
  mocks.getAllSpeechSentences.mockResolvedValue([sentence, last, sentence].map(english => ({ english })));
  const signal = new AbortController().signal;
  const line = () => getPracticeAudio("u", "s", sentence, signal, style);
  const shadow = () => getSentenceDemo("u", "s", sentence, signal, style);
  const full = (force = false) => createSpeechDemo("u", "s", signal, vi.fn(), force, undefined, style);
  await Promise.all([line(), shadow(), full()]);
  expect(mocks.apiFetch).toHaveBeenCalledTimes(2);
  expect(postMessage).toHaveBeenCalledTimes(2);
  expect(await (await full()).audio.text()).toBe("audioaudioaudio");
  await getSentenceDemo("u", "s", last, signal, style);
  await shadow();
  expect(mocks.apiFetch).toHaveBeenCalledTimes(2);
  await full(true);
  expect(mocks.apiFetch).toHaveBeenCalledTimes(4);
  await Promise.all([line(), shadow(), full()]);
  expect(mocks.apiFetch).toHaveBeenCalledTimes(4);
});

it("uses a single lock for a single-line script, even with embedded line breaks", async () => {
  const english = "First line.\nSecond line.";
  mocks.getAllSpeechSentences.mockResolvedValue([{ english }]);
  mocks.apiFetch.mockImplementation(wavResponse);
  await Promise.all([demo(), sentenceDemo(english)]);
  expect(mocks.apiFetch).toHaveBeenCalledOnce();
  expect(mocks.saveDemo).toHaveBeenCalledOnce();
});

it("only synthesizes the changed line after reordering or editing a script", async () => {
  mocks.apiFetch.mockImplementation(wavResponse);
  await demo();
  mocks.getAllSpeechSentences.mockResolvedValue([{ english: last }, { english: first }]);
  await demo();
  expect(mocks.apiFetch).toHaveBeenCalledTimes(2);
  mocks.getAllSpeechSentences.mockResolvedValue([{ english: last }, { english: "New." }]);
  await demo();
  expect(mocks.apiFetch).toHaveBeenCalledTimes(3);
});

it("preserves a legacy combined WAV without calling the paid endpoint", async () => {
  mocks.getAllSpeechSentences.mockResolvedValue([{ english: "One." }, { english: "Two." }]);
  mocks.ttsCache.get.mockResolvedValueOnce(new Blob(["legacy"]));
  await demo();
  expect(mocks.ttsCache.getCacheKey).toHaveBeenCalledWith("One. Two.", 1, "openai", expect.any(String));
  expect(mocks.apiFetch).not.toHaveBeenCalled();
});

it("keeps failed sentence uploads locally and scopes clips by account and style", async () => {
  mocks.saveDemo.mockRejectedValue(new Error("offline"));
  mocks.apiFetch.mockImplementation(wavResponse);
  const signal = new AbortController().signal;
  await sentenceDemo();
  await getPracticeAudio("u", "s", sentence, signal, "competition");
  expect(mocks.apiFetch).toHaveBeenCalledOnce();
  await getSentenceDemo("u2", "s", sentence, signal, "competition");
  await getSentenceDemo("u", "s", sentence, signal, "dramatic");
  expect(mocks.apiFetch).toHaveBeenCalledTimes(3);
});

it("keeps a dispatched WAV for an immediate retry after cancellation", async () => {
  const controller = new AbortController();
  let saved: Blob | undefined;
  mocks.ttsCache.set.mockImplementation(async (_, blob) => { saved = blob; });
  mocks.ttsCache.get.mockImplementation(async () => saved);
  mocks.apiFetch.mockImplementation(async () => {
    controller.abort();
    return wavResponse();
  });
  await expect(sentenceDemo(sentence, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(postMessage).not.toHaveBeenCalled();
  await sentenceDemo();
  expect(mocks.apiFetch).toHaveBeenCalledOnce();
});

it("keeps complete scripts after caching a long run of individual lines", async () => {
  const { cacheDemo, localDemo, removeLocalDemos } = await import("./speechDemoCache");
  const audio = new Blob(["recording"], { type: "audio/mpeg" });
  const folder = "speech-practice/u/demos/s";
  await cacheDemo(folder + "/whole.mp3", { audio }, "script");
  await cacheDemo(folder + "2/whole.mp3", { audio }, "script");
  for (let i = 0; i < 40; i++) await cacheDemo(folder + "/" + i + ".mp3", { audio }, "clip");
  expect(await localDemo(folder + "/whole.mp3")).not.toBeNull();
  expect(await localDemo(folder + "/0.mp3")).not.toBeNull();
  await removeLocalDemos(folder);
  expect(await localDemo(folder + "/whole.mp3")).toBeNull();
  expect(await localDemo(folder + "/0.mp3")).toBeNull();
  expect(await localDemo(folder + "2/whole.mp3")).not.toBeNull();
});
