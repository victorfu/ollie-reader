import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TTSEngine } from "../types/pdf";

const mocks = vi.hoisted(() => ({
  settings: {
    ttsMode: "api" as "api" | "browser",
    ttsEngine: "edge" as TTSEngine,
    speechRate: 1,
  },
  updateTtsMode: vi.fn(),
  apiFetch: vi.fn(),
  getCacheKey: vi.fn((text: string) => text),
  getPendingRequest: vi.fn(),
  setPendingRequest: vi.fn(),
  getCache: vi.fn(),
  setCache: vi.fn(),
  createObjectURL: vi.fn(),
  revokeObjectURL: vi.fn(),
}));

vi.mock("../hooks/useSettings", () => ({
  useSettings: () => ({
    ...mocks.settings,
    updateTtsMode: mocks.updateTtsMode,
  }),
}));
vi.mock("../services/ttsCache", () => ({
  ttsCache: {
    getCacheKey: mocks.getCacheKey,
    getPendingRequest: mocks.getPendingRequest,
    setPendingRequest: mocks.setPendingRequest,
    get: mocks.getCache,
    set: mocks.setCache,
  },
}));
vi.mock("../utils/apiUtil", () => ({ apiFetch: mocks.apiFetch }));

import { useSpeechState } from "../hooks/useSpeechState";
import type { SpeechContextType } from "./SpeechContextType";
import { SpeechProvider } from "./SpeechContext";
import { ETTS_API_BASE_URL } from "../constants/api";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

class MockAudio {
  static instances: MockAudio[] = [];

  readonly src: string;
  currentTime = 0;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  play = vi.fn().mockResolvedValue(undefined);
  pause = vi.fn();

  constructor(src: string) {
    this.src = src;
    MockAudio.instances.push(this);
  }
}

class MockUtterance {
  readonly text: string;
  lang = "";
  voice: SpeechSynthesisVoice | null = null;
  rate = 1;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

let root: Root | null;
let host: HTMLDivElement | null;
let currentSpeech: SpeechContextType | null;
let spokenUtterances: MockUtterance[];
let cancelSpeech: ReturnType<typeof vi.fn>;
let originalAudio: PropertyDescriptor | undefined;
let originalUtterance: PropertyDescriptor | undefined;
let originalCreateObjectURL: typeof URL.createObjectURL | undefined;
let originalRevokeObjectURL: typeof URL.revokeObjectURL | undefined;
let originalSpeechSynthesis: PropertyDescriptor | undefined;

function Probe() {
  const speech = useSpeechState();
  useEffect(() => {
    currentSpeech = speech;
  });
  return null;
}

function speech(): SpeechContextType {
  if (!currentSpeech) throw new Error("Speech context did not render");
  return currentSpeech;
}

async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mountProvider() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(
      <SpeechProvider>
        <Probe />
      </SpeechProvider>,
    );
  });
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
    .IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  mocks.settings.ttsMode = "api";
  mocks.settings.ttsEngine = "edge";
  mocks.settings.speechRate = 1;
  mocks.getPendingRequest.mockReturnValue(null);
  mocks.setCache.mockResolvedValue(undefined);
  root = null;
  host = null;
  currentSpeech = null;
  MockAudio.instances = [];
  spokenUtterances = [];
  cancelSpeech = vi.fn();

  originalAudio = Object.getOwnPropertyDescriptor(globalThis, "Audio");
  originalUtterance = Object.getOwnPropertyDescriptor(
    globalThis,
    "SpeechSynthesisUtterance",
  );
  originalSpeechSynthesis = Object.getOwnPropertyDescriptor(
    window,
    "speechSynthesis",
  );
  Object.defineProperty(globalThis, "Audio", {
    configurable: true,
    value: MockAudio,
  });
  Object.defineProperty(globalThis, "SpeechSynthesisUtterance", {
    configurable: true,
    value: MockUtterance,
  });
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: {
      cancel: cancelSpeech,
      getVoices: vi.fn(() => []),
      speak: vi.fn((utterance: MockUtterance) => {
        spokenUtterances.push(utterance);
      }),
      onvoiceschanged: null,
    },
  });

  originalCreateObjectURL = URL.createObjectURL;
  originalRevokeObjectURL = URL.revokeObjectURL;
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: mocks.createObjectURL,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: mocks.revokeObjectURL,
  });
});

afterEach(() => {
  localStorage.removeItem("ollie-reader-compute-mode");
  vi.useRealTimers();
  if (root) act(() => root?.unmount());
  host?.remove();
  if (originalAudio) Object.defineProperty(globalThis, "Audio", originalAudio);
  else Reflect.deleteProperty(globalThis, "Audio");
  if (originalUtterance) {
    Object.defineProperty(
      globalThis,
      "SpeechSynthesisUtterance",
      originalUtterance,
    );
  } else {
    Reflect.deleteProperty(globalThis, "SpeechSynthesisUtterance");
  }
  if (originalSpeechSynthesis) {
    Object.defineProperty(window, "speechSynthesis", originalSpeechSynthesis);
  } else {
    Reflect.deleteProperty(window, "speechSynthesis");
  }
  if (originalCreateObjectURL) {
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: originalCreateObjectURL,
    });
  } else {
    Reflect.deleteProperty(URL, "createObjectURL");
  }
  if (originalRevokeObjectURL) {
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: originalRevokeObjectURL,
    });
  } else {
    Reflect.deleteProperty(URL, "revokeObjectURL");
  }
});

describe("SpeechProvider request ownership", () => {
  it("replays cached audio after completion and ignores the previous audio's end event", async () => {
    mocks.getCache.mockResolvedValue(new Blob(["audio"]));
    mocks.createObjectURL.mockReturnValueOnce("blob:first").mockReturnValueOnce("blob:second");
    await mountProvider();
    act(() => speech().speak("huddle"));
    await flushPromises();
    const first = MockAudio.instances[0];
    act(() => first.onended?.());
    expect(speech().isSpeaking).toBe(false);

    act(() => speech().speak("huddle"));
    await flushPromises();
    const second = MockAudio.instances[1];
    expect(second.play).toHaveBeenCalledOnce();
    act(() => first.onended?.());
    expect(speech().isSpeaking).toBe(true);
    act(() => second.onended?.());
    expect(speech().isSpeaking).toBe(false);
    expect(mocks.apiFetch).not.toHaveBeenCalled();
  });

  it("caches authenticated OpenAI speech at natural speed and replays locally", async () => {
    localStorage.setItem("ollie-reader-compute-mode", "local");
    mocks.settings.ttsEngine = "openai";
    mocks.settings.speechRate = 0.7;
    const blob = new Blob([new Uint8Array(48)], { type: "audio/wav" });
    mocks.getCache.mockResolvedValueOnce(null).mockResolvedValueOnce(blob);
    mocks.apiFetch.mockResolvedValueOnce({ ok: true, blob: async () => blob });
    await mountProvider();
    act(() => speech().speak("hello"));
    await flushPromises();
    expect(mocks.apiFetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/openai\/speech$/), expect.objectContaining({
      includeAuthToken: true, includeAppCheckToken: true, body: JSON.stringify({ text: "hello" }),
    }));
    expect(mocks.getCacheKey).toHaveBeenCalledWith("hello", 1, "openai", "gpt-realtime-2.1-mini:marin:v1");
    expect(mocks.setCache).toHaveBeenCalledWith("hello", blob);
    const playback = speech().speakAsync("hello");
    await flushPromises();
    expect(MockAudio.instances[1]).toMatchObject({ playbackRate: 0.7 });
    act(() => MockAudio.instances[1].onended?.());
    await playback;
    expect(mocks.apiFetch).toHaveBeenCalledOnce();
  });

  it("routes API speech through Edge with its cloud base and cache namespace", async () => {
    mocks.getCache.mockResolvedValue(null);
    mocks.apiFetch.mockResolvedValue({ ok: true, blob: async () => new Blob(["audio"]) });
    mocks.createObjectURL.mockReturnValue("blob:audio");
    await mountProvider();
    act(() => speech().speak("hello"));
    await flushPromises();
    expect(mocks.apiFetch).toHaveBeenCalledWith(
      `${ETTS_API_BASE_URL}/api/etts`,
      expect.objectContaining({ method: "POST", body: JSON.stringify({ text: "hello", speed: 1 }), signal: expect.any(AbortSignal) }),
    );
    expect(mocks.setCache).toHaveBeenCalledOnce();
    expect(mocks.getCacheKey).toHaveBeenCalledWith("hello", 1, "edge");
  });

  it.each([
    [{ detail: "Edge TTS 語音合成逾時" }, "Edge TTS 語音合成逾時"],
    [{ detail: [] }, "TTS API 錯誤: 504"],
    [null, "TTS API 錯誤: 504"],
  ])("surfaces error detail or HTTP status for %j", async (body, message) => {
    mocks.getCache.mockResolvedValue(null);
    mocks.apiFetch.mockResolvedValue({
      ok: false, status: 504,
      json: async () => { if (body === null) throw new SyntaxError("not JSON"); return body; },
    });
    await mountProvider();
    await act(async () => { await expect(speech().speakAsync("hello")).rejects.toThrow(message); });
    expect(mocks.apiFetch).toHaveBeenCalledOnce();
    expect(mocks.setCache).not.toHaveBeenCalled();
    expect(MockAudio.instances).toHaveLength(0);
  });

  it("falls back to the system voice when the API request fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.getCache.mockResolvedValue(null);
    mocks.apiFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    await mountProvider();
    act(() => speech().speak("apple"));
    await flushPromises();

    expect(MockAudio.instances).toHaveLength(0);
    expect(spokenUtterances.map((u) => u.text)).toEqual(["apple"]);
    expect(speech().isSpeaking).toBe(true);
    expect(speech().isLoadingAudio).toBe(false);
    act(() => spokenUtterances[0].onend?.());
    expect(speech().isSpeaking).toBe(false);
  });

  it("falls back to the system voice when the API answers with an error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.getCache.mockResolvedValue(null);
    mocks.apiFetch.mockResolvedValue({
      ok: false, status: 429, json: async () => ({ detail: "quota" }),
    });
    await mountProvider();
    act(() => speech().speak("apple"));
    await flushPromises();
    expect(spokenUtterances.map((u) => u.text)).toEqual(["apple"]);
  });

  it("does not fall back when the API speech was cancelled", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.getCache.mockResolvedValue(null);
    mocks.apiFetch.mockImplementation(
      (_path: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    await mountProvider();
    act(() => speech().speak("apple"));
    await flushPromises();
    act(() => speech().stopSpeaking());
    await flushPromises();
    expect(spokenUtterances).toHaveLength(0);
  });

  it("does not speak a failed request over the speech that replaced it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let rejectOld!: (reason: unknown) => void;
    mocks.getCache.mockImplementation((key: string) =>
      key === "old"
        ? new Promise((_resolve, reject) => {
            rejectOld = reject;
          })
        : Promise.resolve(new Blob(["latest"])),
    );
    mocks.createObjectURL.mockReturnValue("blob:latest");
    await mountProvider();
    act(() => speech().speak("old"));
    await flushPromises();
    act(() => speech().speak("latest"));
    await flushPromises();
    await act(async () => {
      rejectOld(new Error("cache broke"));
      await Promise.resolve();
    });
    await flushPromises();
    expect(spokenUtterances).toHaveLength(0);
    expect(MockAudio.instances).toHaveLength(1);
  });

  it("does not use the system voice when the API speech succeeds", async () => {
    mocks.getCache.mockResolvedValue(new Blob(["audio"]));
    mocks.createObjectURL.mockReturnValue("blob:audio");
    await mountProvider();
    act(() => speech().speak("apple"));
    await flushPromises();
    expect(MockAudio.instances).toHaveLength(1);
    expect(spokenUtterances).toHaveLength(0);
  });

  it("does not let an older cache lookup start after the latest speech", async () => {
    const oldLookup = deferred<Blob | null>();
    const oldBlob = new Blob(["old"]);
    const latestBlob = new Blob(["latest"]);
    mocks.getCache.mockImplementation((key: string) =>
      key === "old" ? oldLookup.promise : Promise.resolve(latestBlob),
    );
    mocks.createObjectURL.mockImplementation((blob: Blob) =>
      blob === oldBlob ? "blob:old" : "blob:latest",
    );
    await mountProvider();

    act(() => speech().speak("old"));
    act(() => speech().speak("latest"));
    await flushPromises();

    expect(MockAudio.instances.map((audio) => audio.src)).toEqual([
      "blob:latest",
    ]);

    oldLookup.resolve(oldBlob);
    await flushPromises();
    expect(MockAudio.instances.map((audio) => audio.src)).toEqual([
      "blob:latest",
    ]);
  });

  it("retries a same-key request instead of inheriting the stopped request's abort", async () => {
    const latestBlob = new Blob(["latest"]);
    let pendingRequest: Promise<Blob> | null = null;
    mocks.getCache.mockResolvedValue(null);
    mocks.getPendingRequest.mockImplementation(() => pendingRequest);
    mocks.setPendingRequest.mockImplementation(
      (_key: string, request: Promise<Blob>) => {
        pendingRequest = request;
      },
    );
    mocks.apiFetch
      .mockImplementationOnce(
        (_path: string, options: RequestInit) =>
          new Promise((_resolve, reject) => {
            options.signal?.addEventListener("abort", () => {
              reject(options.signal?.reason);
            });
          }),
      )
      .mockResolvedValueOnce({
        ok: true,
        blob: async () => latestBlob,
      });
    mocks.createObjectURL.mockReturnValue("blob:latest");
    await mountProvider();

    act(() => speech().speak("same"));
    await flushPromises();
    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);

    act(() => speech().speak("same"));
    await flushPromises();

    expect(mocks.apiFetch).toHaveBeenCalledTimes(2);
    expect(MockAudio.instances.map((audio) => audio.src)).toEqual([
      "blob:latest",
    ]);
  });

  it("settles superseded async speech and clears its old timeout", async () => {
    vi.useFakeTimers();
    const firstBlob = new Blob(["first"]);
    const secondBlob = new Blob(["second"]);
    mocks.getCache.mockImplementation((key: string) =>
      Promise.resolve(key === "first" ? firstBlob : secondBlob),
    );
    mocks.createObjectURL.mockImplementation((blob: Blob) =>
      blob === firstBlob ? "blob:first" : "blob:second",
    );
    await mountProvider();

    const first = speech().speakAsync("first");
    await flushPromises();
    const firstAudio = MockAudio.instances[0];
    act(() => vi.advanceTimersByTime(20_000));

    const second = speech().speakAsync("second");
    await first;
    await flushPromises();
    const secondAudio = MockAudio.instances[1];

    expect(firstAudio.pause).toHaveBeenCalledOnce();
    act(() => vi.advanceTimersByTime(10_000));
    expect(secondAudio.pause).not.toHaveBeenCalled();

    act(() => secondAudio.onended?.());
    await second;
  });

  it("stops API audio and settles its promise when the provider unmounts", async () => {
    const blob = new Blob(["api"]);
    mocks.getCache.mockResolvedValue(blob);
    mocks.createObjectURL.mockReturnValue("blob:api");
    await mountProvider();

    const playback = speech().speakAsync("api");
    await flushPromises();
    const audio = MockAudio.instances[0];

    act(() => root?.unmount());
    root = null;
    await playback;

    expect(audio.pause).toHaveBeenCalledOnce();
    expect(mocks.revokeObjectURL).toHaveBeenCalledWith("blob:api");
  });

  it("keeps browser speech synthesis and resolves on its natural end", async () => {
    mocks.settings.ttsMode = "browser";
    await mountProvider();

    const playback = speech().speakAsync("browser speech");
    expect(spokenUtterances).toHaveLength(1);
    expect(mocks.apiFetch).not.toHaveBeenCalled();
    act(() => spokenUtterances[0].onend?.());

    await expect(playback).resolves.toBeUndefined();
    expect(speech().isSpeaking).toBe(false);
  });
});

describe("SpeechProvider system-voice error reporting", () => {
  const SPEECH_FAILED = "Speech playback failed";

  it.each([
    ["omitted", undefined],
    ["false", { reportErrors: false }],
  ])("resolves without speech synthesis support when reportErrors is %s", async (_label, options) => {
    mocks.settings.ttsMode = "browser";
    Reflect.deleteProperty(window, "speechSynthesis");
    await mountProvider();

    expect(speech().speechSupported).toBe(false);
    await expect(speech().speakAsync("hi", options)).resolves.toBeUndefined();
  });

  it("rejects without speech synthesis support when reportErrors is true", async () => {
    mocks.settings.ttsMode = "browser";
    Reflect.deleteProperty(window, "speechSynthesis");
    await mountProvider();

    await expect(
      speech().speakAsync("hi", { reportErrors: true }),
    ).rejects.toThrow(SPEECH_FAILED);
  });

  it.each([
    ["omitted", undefined],
    ["false", { reportErrors: false }],
  ])("resolves when the utterance errors and reportErrors is %s", async (_label, options) => {
    mocks.settings.ttsMode = "browser";
    await mountProvider();

    const playback = speech().speakAsync("hi", options);
    expect(spokenUtterances).toHaveLength(1);
    act(() => spokenUtterances[0].onerror?.({ error: "synthesis-failed" }));

    await expect(playback).resolves.toBeUndefined();
    expect(speech().isSpeaking).toBe(false);
  });

  it("rejects when the utterance errors and reportErrors is true", async () => {
    mocks.settings.ttsMode = "browser";
    await mountProvider();

    const playback = speech().speakAsync("hi", { reportErrors: true });
    const rejection = expect(playback).rejects.toThrow(SPEECH_FAILED);
    expect(spokenUtterances).toHaveLength(1);
    act(() => spokenUtterances[0].onerror?.({ error: "synthesis-failed" }));

    await rejection;
    expect(speech().isSpeaking).toBe(false);
  });

  it("still resolves with reportErrors when the utterance ends normally", async () => {
    mocks.settings.ttsMode = "browser";
    await mountProvider();

    const playback = speech().speakAsync("hi", { reportErrors: true });
    act(() => spokenUtterances[0].onend?.());

    await expect(playback).resolves.toBeUndefined();
  });

  it.each([
    ["omitted", undefined],
    ["true", { reportErrors: true }],
  ])("resolves when stopSpeaking interrupts playback and reportErrors is %s", async (_label, options) => {
    mocks.settings.ttsMode = "browser";
    await mountProvider();

    const playback = speech().speakAsync("hi", options);
    const utterance = spokenUtterances[0];
    act(() => speech().stopSpeaking());
    // Browsers report the cancelled utterance as an error event.
    act(() => utterance.onerror?.({ error: "interrupted" }));

    await expect(playback).resolves.toBeUndefined();
    expect(cancelSpeech).toHaveBeenCalled();
  });

  it("resolves when a newer speech supersedes the pending one with reportErrors", async () => {
    mocks.settings.ttsMode = "browser";
    await mountProvider();

    const first = speech().speakAsync("first", { reportErrors: true });
    const firstUtterance = spokenUtterances[0];
    const second = speech().speakAsync("second", { reportErrors: true });
    act(() => firstUtterance.onerror?.({ error: "interrupted" }));

    await expect(first).resolves.toBeUndefined();
    act(() => spokenUtterances[1].onend?.());
    await expect(second).resolves.toBeUndefined();
  });

  it("resolves on the 30 second timeout even when reportErrors is true", async () => {
    vi.useFakeTimers();
    mocks.settings.ttsMode = "browser";
    await mountProvider();

    const playback = speech().speakAsync("hi", { reportErrors: true });
    act(() => vi.advanceTimersByTime(30_000));

    await expect(playback).resolves.toBeUndefined();
  });
});

it("aborts a one-off audio source when ordinary browser reading starts", async () => {
  mocks.settings.ttsMode = "browser";
  await mountProvider();
  let release!: (blob: Blob) => void;
  const pending = new Promise<Blob>(resolve => { release = resolve; });
  const loadAudio = vi.fn<(signal: AbortSignal) => Promise<Blob>>(() => pending);
  act(() => { void speech().speakAsync("script", { loadAudio }); });
  expect(speech().isLoadingAudio).toBe(true);
  act(() => speech().speak("reader"));
  expect(loadAudio.mock.calls[0][0].aborted).toBe(true);
  release(new Blob(["late"]));
  await flushPromises();
  expect(MockAudio.instances).toHaveLength(0);
  expect(spokenUtterances.map(item => item.text)).toEqual(["reader"]);
  expect(mocks.apiFetch).not.toHaveBeenCalled();
});

it("plays a supplied clip once and restores ordinary API reading on the next call", async () => {
  const clip = new Blob(["styled"]);
  const regular = new Blob(["ordinary"]);
  mocks.getCache.mockResolvedValue(regular);
  await mountProvider();
  act(() => { void speech().speakAsync("line", { loadAudio: async () => clip }); });
  await flushPromises();
  expect(mocks.createObjectURL).toHaveBeenLastCalledWith(clip);
  expect(mocks.getCache).not.toHaveBeenCalled();
  act(() => MockAudio.instances[0].onended?.());
  act(() => { void speech().speakAsync("line"); });
  await flushPromises();
  expect(mocks.createObjectURL).toHaveBeenLastCalledWith(regular);
  expect(mocks.getCache).toHaveBeenCalledOnce();
  expect(MockAudio.instances).toHaveLength(2);
});

it("retains a paused clip beyond the timeout and ignores stale controls", async () => {
  await mountProvider();
  vi.useFakeTimers();
  const onReady = vi.fn();
  act(() => { void speech().speakAsync("line", { loadAudio: async () => new Blob(), onReady }); });
  await flushPromises();
  const audio = MockAudio.instances[0];
  audio.currentTime = 4;
  const setPaused = onReady.mock.calls[0][0];
  act(() => setPaused(true));
  act(() => vi.advanceTimersByTime(220_000));
  expect(audio.currentTime).toBe(4);
  expect(audio.pause).toHaveBeenCalledOnce();
  act(() => setPaused(false));
  expect(audio.play).toHaveBeenCalledTimes(2);
  act(() => audio.onended?.());
  act(() => setPaused(false));
  expect(audio.play).toHaveBeenCalledTimes(2);
});

it("releases paused browser speech when stopping", async () => {
  mocks.settings.ttsMode = "browser";
  await mountProvider();
  const pause = vi.fn();
  const resume = vi.fn();
  Object.assign(window.speechSynthesis, { pause, resume });
  const onReady = vi.fn();
  act(() => { void speech().speakAsync("line", { onReady }); });
  act(() => onReady.mock.calls[0][0](true));
  expect(pause).toHaveBeenCalledOnce();
  act(() => speech().stopSpeaking());
  expect(resume).toHaveBeenCalledOnce();
});

it("plays an already speed-adjusted Edge clip at its native rate", async () => {
  mocks.settings.speechRate = 0.7;
  await mountProvider();
  act(() => {
    void speech().speakAsync("next", {
      loadAudio: async () => new Blob(["edge"]),
      rateAlreadyApplied: true,
    });
  });
  await flushPromises();
  expect(MockAudio.instances[0].play).toHaveBeenCalledOnce();
  expect(MockAudio.instances[0]).not.toHaveProperty("playbackRate", 0.7);
  expect(mocks.apiFetch).not.toHaveBeenCalled();
});
