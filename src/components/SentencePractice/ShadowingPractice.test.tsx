import { act, StrictMode, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SpeechContext, type SpeechContextType } from "../../contexts/SpeechContextType";
import type { PracticeSentence, Speech } from "../../types/sentencePractice";
import type { ShadowingFeedback } from "../../types/shadowing";
import ShadowingPractice from "./ShadowingPractice";
import { SpeechDemo } from "./SpeechDemo";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  getAllSpeechSentences: vi.fn(),
  getSentenceDemo: vi.fn(),
  createSpeechDemo: vi.fn(),
  requestShadowingFeedback: vi.fn(),
  decodeTo16k: vi.fn(),
  encodeWav: vi.fn(),
  isSilent: vi.fn(),
  useAudioRecorder: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("../../services/sentencePracticeService", () => ({
  getAllSpeechSentences: mocks.getAllSpeechSentences,
}));
vi.mock("../../services/speechDemo", () => ({
  getSentenceDemo: mocks.getSentenceDemo,
  createSpeechDemo: mocks.createSpeechDemo,
}));
vi.mock("../../services/shadowingFeedback", () => ({
  requestShadowingFeedback: mocks.requestShadowingFeedback,
}));
vi.mock("../../utils/wavEncode", () => ({
  SHADOWING_RATE: 16000,
  decodeTo16k: mocks.decodeTo16k,
  encodeWav: mocks.encodeWav,
  isSilent: mocks.isSilent,
}));
vi.mock("../../hooks/useAudioRecorder", () => ({ useAudioRecorder: mocks.useAudioRecorder }));
vi.mock("../../utils/logger", () => ({
  logger: { warn: mocks.warn, error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

const RATE = 16000;
const speech: Speech = {
  id: "speech", userId: "reader", name: "My speech", createdAt: new Date(0), updatedAt: new Date(0),
};
const sentence = (id: string, english: string, chinese: string): PracticeSentence => ({
  id, english, chinese, userId: "reader", speechId: "speech", createdAt: new Date(0), updatedAt: new Date(0),
});
const first = sentence("one", "Every small step matters.", "每一小步都很重要。");
const second = sentence("two", "Thank you for listening.", "謝謝大家聆聽。");
const good: ShadowingFeedback = {
  status: "ok",
  heard: "Every small step matters.",
  praise: "整句很流暢！",
  tips: [
    { focus: "matters", advice: "t 輕輕帶過" },
    { focus: "語調", advice: "句尾往下收" },
  ],
  model: "test",
};

const initialRecorder = {
  isRecording: false, isStarting: false, isPaused: false, isFinalizing: false, recordingTime: 0,
  audioUrl: null as string | null, audioBlob: null as Blob | null,
  isSupported: true, error: null as string | null,
};
let recorder = initialRecorder;
let notify: () => void = () => {};
const setRecorder = (patch: Partial<typeof initialRecorder>) => {
  recorder = { ...recorder, ...patch };
  notify();
};
const controls = {
  startRecording: vi.fn(async () => {
    setRecorder({ isRecording: true, recordingTime: 0, audioUrl: null, audioBlob: null, error: null });
    return true;
  }),
  stopRecording: vi.fn(() => setRecorder({ isRecording: false, isFinalizing: true })),
  pauseRecording: vi.fn(),
  resumeRecording: vi.fn(),
  resetRecording: vi.fn(() => setRecorder({ ...initialRecorder, isSupported: recorder.isSupported })),
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

let host: HTMLDivElement;
let root: Root;
const onClose = vi.fn();
const play = vi.fn(async () => {});
const pause = vi.fn();
let urls: Set<string>;

const text = () => host.textContent ?? "";
const buttons = (name: string) => [...host.querySelectorAll("button")]
  .filter((node) => (node.getAttribute("aria-label") ?? node.textContent)?.trim() === name);
const button = (name: string) => {
  const [found] = buttons(name);
  if (!found) throw new Error(`No button: ${name}`);
  return found;
};
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve)); });
const click = async (name: string) => {
  act(() => button(name).click());
  await flush();
};
const mount = async () => {
  act(() => root.render(<ShadowingPractice speech={speech} onClose={onClose} />));
  await flush();
};
const finishTake = async (take = new Blob(["take"], { type: "audio/webm" })) => {
  act(() => setRecorder({ isFinalizing: false, audioBlob: take, audioUrl: "blob:take" }));
  await flush();
  return take;
};
const record = async () => {
  await click("錄音");
  await click("停止");
  return finishTake();
};
/** Records for `ms` of wall-clock time, without waiting for it. */
const recordFor = async (ms: number, take?: Blob) => {
  const now = performance.now.bind(performance);
  await click("錄音");
  vi.spyOn(performance, "now").mockImplementation(() => now() + ms);
  await click("停止");
  return finishTake(take);
};

beforeEach(() => {
  vi.resetAllMocks();
  recorder = initialRecorder;
  controls.startRecording.mockImplementation(async () => {
    setRecorder({ isRecording: true, recordingTime: 0, audioUrl: null, audioBlob: null, error: null });
    return true;
  });
  controls.stopRecording.mockImplementation(() => setRecorder({ isRecording: false, isFinalizing: true }));
  controls.resetRecording.mockImplementation(
    () => setRecorder({ ...initialRecorder, isSupported: recorder.isSupported }),
  );
  mocks.useAudioRecorder.mockImplementation(function useFakeRecorder() {
    const [, render] = useState({});
    useEffect(() => {
      notify = () => render({});
      return () => { notify = () => {}; };
    }, []);
    return { ...recorder, ...controls };
  });
  mocks.getAllSpeechSentences.mockResolvedValue([first, second]);
  mocks.getSentenceDemo.mockImplementation(async () => new Blob(["mp3"], { type: "audio/mpeg" }));
  mocks.decodeTo16k.mockImplementation(async () => ({ samples: new Float32Array(RATE), durationMs: 1000 }));
  mocks.encodeWav.mockImplementation((samples: Float32Array) => new Blob([`${samples.length}`], { type: "audio/wav" }));
  mocks.isSilent.mockReturnValue(false);
  mocks.requestShadowingFeedback.mockResolvedValue(good);
  play.mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(pause);
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
  urls = new Set();
  let count = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
    const url = `blob:demo-${++count}`;
    urls.add(url);
    return url;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => { urls.delete(url); });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

it("shows the Chinese translation when the reader switched it on", async () => {
  localStorage.setItem(JSON.stringify(["speechShowChinese", "reader"]), "1");
  try {
    await mount();
    expect(text()).toContain(first.chinese);
  } finally {
    localStorage.clear();
  }
});

it("shows one sentence at a time with its position", async () => {
  await mount();
  expect(mocks.getAllSpeechSentences).toHaveBeenCalledWith("reader", "speech");
  expect(text()).toContain(first.english);
  expect(text()).not.toContain(first.chinese);
  expect(text()).toContain("第 1 / 2 句");
  expect(button("上一句").disabled).toBe(true);
  await click("下一句");
  expect(text()).toContain(second.english);
  expect(text()).not.toContain(first.english);
  expect(text()).toContain("第 2 / 2 句");
  expect(button("下一句").disabled).toBe(true);
  await click("上一句");
  expect(text()).toContain(first.english);
});

it("reports a failure to load the sentences without internal details", async () => {
  mocks.getAllSpeechSentences.mockRejectedValue(new Error("permission-denied"));
  await mount();
  expect(text()).toContain("載入句子失敗。");
  expect(text()).not.toContain("permission-denied");
});

it("lets her replay the take while the coach listens, then shows praise and tips in order", async () => {
  const reply = deferred<ShadowingFeedback>();
  mocks.requestShadowingFeedback.mockReturnValue(reply.promise);
  await mount();
  expect(button("聽我的").disabled).toBe(true);
  await record();
  expect(text()).toContain("教練正在聽…");
  expect(button("聽我的").disabled).toBe(false);
  await act(async () => reply.resolve(good));
  expect(text()).not.toContain("教練正在聽…");
  const order = ["整句很流暢！", "matters", "t 輕輕帶過", "語調", "句尾往下收", "教練回覆時間"]
    .map((part) => text().lastIndexOf(part));
  expect(order).not.toContain(-1);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(mocks.requestShadowingFeedback).toHaveBeenCalledTimes(1);
  expect(mocks.requestShadowingFeedback.mock.calls[0][0]).toBe(first.english);
});

it("trims both clips to the lengths the server accepts", async () => {
  mocks.decodeTo16k.mockImplementation(async () => ({ samples: new Float32Array(RATE * 60), durationMs: 60_000 }));
  await mount();
  await record();
  const [, demo, take] = mocks.requestShadowingFeedback.mock.calls[0];
  expect(await demo.text()).toBe(String(RATE * 45));
  expect(await take.text()).toBe(String(RATE * 30));
});

it("asks for another take when the coach could not hear it", async () => {
  mocks.requestShadowingFeedback.mockResolvedValue({ ...good, status: "unclear" });
  await mount();
  await record();
  expect(text()).toContain("教練沒聽清楚，再錄一次試試看！");
  expect(text()).not.toContain("t 輕輕帶過");
  expect(text()).not.toContain("整句很流暢！");
});

it("resends the same audio after the coach fails", async () => {
  mocks.requestShadowingFeedback.mockRejectedValueOnce(new Error("upstream 502"));
  await mount();
  await record();
  expect(text()).toContain("教練現在沒辦法聽。");
  expect(text()).not.toContain("upstream 502");
  expect(button("聽我的").disabled).toBe(false);
  await click("再請教練聽一次");
  const [before, after] = mocks.requestShadowingFeedback.mock.calls;
  expect(after[1]).toBe(before[1]);
  expect(after[2]).toBe(before[2]);
  expect(controls.startRecording).toHaveBeenCalledTimes(1);
  expect(text()).toContain("整句很流暢！");
  expect(text()).not.toContain("教練現在沒辦法聽。");
});

it("keeps a longer take that cannot be decoded and lets her retry", async () => {
  await mount();
  mocks.decodeTo16k.mockRejectedValueOnce(new Error("EncodingError"));
  await recordFor(600);
  expect(text()).toContain("教練現在沒辦法聽。");
  expect(button("聽我的").disabled).toBe(false);
  expect(mocks.requestShadowingFeedback).not.toHaveBeenCalled();
  await click("再請教練聽一次");
  expect(text()).toContain("整句很流暢！");
});

it("asks for another take when one under half a second cannot be decoded", async () => {
  await mount();
  mocks.decodeTo16k.mockRejectedValue(new Error("EncodingError"));
  await recordFor(100);
  expect(text()).toContain("好像沒有錄到聲音，再錄一次吧！");
  expect(text()).not.toContain("教練現在沒辦法聽。");
  expect(buttons("再請教練聽一次")).toHaveLength(0);
  expect(mocks.requestShadowingFeedback).not.toHaveBeenCalled();
});

it("asks for another take when the recording is empty, however long it ran", async () => {
  await mount();
  mocks.decodeTo16k.mockRejectedValue(new Error("EncodingError"));
  await recordFor(5000, new Blob([], { type: "audio/webm" }));
  expect(text()).toContain("好像沒有錄到聲音，再錄一次吧！");
  expect(buttons("再請教練聽一次")).toHaveLength(0);
  expect(mocks.requestShadowingFeedback).not.toHaveBeenCalled();
});

it.each([
  ["under half a second", 499, false],
  ["silent", 1000, true],
])("does not send a take that is %s", async (_name, durationMs, silent) => {
  mocks.decodeTo16k.mockResolvedValue({ samples: new Float32Array(100), durationMs });
  mocks.isSilent.mockReturnValue(silent);
  await mount();
  await record();
  expect(text()).toContain("好像沒有錄到聲音，再錄一次吧！");
  expect(mocks.requestShadowingFeedback).not.toHaveBeenCalled();
});

it.each([
  ["unsupported", { isSupported: false }],
  ["blocked", { error: "raw recorder message" }],
])("still plays demos and moves between sentences when the microphone is %s", async (_name, patch) => {
  recorder = { ...initialRecorder, ...patch };
  await mount();
  act(() => setRecorder(patch));
  expect(text()).toContain("沒辦法使用麥克風。請到瀏覽器設定允許麥克風後再試。");
  expect(text()).not.toContain("raw recorder message");
  await click("聽示範");
  expect(play).toHaveBeenCalledTimes(1);
  await click("下一句");
  expect(text()).toContain(second.english);
  expect(mocks.requestShadowingFeedback).not.toHaveBeenCalled();
});

it("disables recording when it is unsupported, and allows another try after a refusal", async () => {
  recorder = { ...initialRecorder, error: "refused" };
  controls.resetRecording.mockImplementation(() => {});
  await mount();
  expect(button("錄音").disabled).toBe(false);
  act(() => setRecorder({ error: null, isSupported: false }));
  expect(button("錄音").disabled).toBe(true);
});

it("recovers when the microphone is refused once and then allowed", async () => {
  controls.startRecording.mockImplementationOnce(async () => {
    setRecorder({ isStarting: true, audioUrl: null, audioBlob: null, error: null });
    await Promise.resolve();
    setRecorder({ isStarting: false, error: "raw recorder message" });
    return false;
  });
  await mount();
  await click("錄音");
  expect(controls.startRecording).toHaveBeenCalledTimes(1);
  expect(text()).toContain("沒辦法使用麥克風。請到瀏覽器設定允許麥克風後再試。");
  expect(text()).not.toContain("教練正在聽…");
  expect(mocks.requestShadowingFeedback).not.toHaveBeenCalled();
  await record();
  expect(controls.startRecording).toHaveBeenCalledTimes(2);
  expect(text()).not.toContain("沒辦法使用麥克風");
  expect(mocks.requestShadowingFeedback).toHaveBeenCalledTimes(1);
  expect(text()).toContain("整句很流暢！");
});

it("drops pending advice when she moves on", async () => {
  const reply = deferred<ShadowingFeedback>();
  mocks.requestShadowingFeedback.mockReturnValue(reply.promise);
  await mount();
  await record();
  const signal: AbortSignal = mocks.requestShadowingFeedback.mock.calls[0][3];
  await click("下一句");
  expect(signal.aborted).toBe(true);
  expect(button("聽我的").disabled).toBe(true);
  await act(async () => reply.resolve(good));
  expect(text()).not.toContain("整句很流暢！");
  await click("上一句");
  expect(text()).not.toContain("整句很流暢！");
  expect(text()).not.toContain("教練正在聽…");
});

it("shows no failure when an aborted request rejects with an ordinary error", async () => {
  const reply = deferred<ShadowingFeedback>();
  mocks.requestShadowingFeedback.mockReturnValue(reply.promise);
  await mount();
  await record();
  await click("下一句");
  await act(async () => reply.reject(new Error("network")));
  expect(text()).not.toContain("教練現在沒辦法聽。");
  expect(mocks.warn).not.toHaveBeenCalled();
});

it("ignores a take that arrives together with a sentence change", async () => {
  await mount();
  await click("錄音");
  await click("停止");
  await act(async () => {
    setRecorder({ isFinalizing: false, audioBlob: new Blob(["late"]), audioUrl: "blob:late" });
    button("下一句").click();
  });
  await flush();
  expect(text()).toContain(second.english);
  expect(button("聽我的").disabled).toBe(true);
  expect(mocks.requestShadowingFeedback).not.toHaveBeenCalled();
});

it("cancels everything and releases the microphone on unmount", async () => {
  mocks.requestShadowingFeedback.mockReturnValue(new Promise(() => {}));
  await mount();
  await record();
  controls.resetRecording.mockClear();
  pause.mockClear();
  act(() => root.render(null));
  expect(mocks.requestShadowingFeedback.mock.calls[0][3].aborted).toBe(true);
  expect(mocks.getSentenceDemo.mock.calls[0][3].aborted).toBe(true);
  expect(controls.resetRecording).toHaveBeenCalled();
  expect(pause).toHaveBeenCalled();
  expect(urls.size).toBe(0);
});

it("does not offer practice for a sentence that is too long", async () => {
  mocks.getAllSpeechSentences.mockResolvedValue([sentence("long", "a".repeat(301), "長"), second]);
  await mount();
  expect(text()).toContain("這句太長，請先拆成兩句。");
  expect(button("錄音").disabled).toBe(true);
  expect(button("聽示範").disabled).toBe(true);
  expect(mocks.getSentenceDemo).not.toHaveBeenCalled();
  await click("下一句");
  expect(text()).not.toContain("這句太長");
  expect(button("錄音").disabled).toBe(false);
});

it("allows a sentence of exactly 300 characters", async () => {
  mocks.getAllSpeechSentences.mockResolvedValue([sentence("long", "a".repeat(300), "長")]);
  await mount();
  expect(button("錄音").disabled).toBe(false);
});

it("stops recording at 30 seconds", async () => {
  await mount();
  await click("錄音");
  act(() => setRecorder({ recordingTime: 29 }));
  expect(controls.stopRecording).not.toHaveBeenCalled();
  act(() => setRecorder({ recordingTime: 30 }));
  expect(controls.stopRecording).toHaveBeenCalledTimes(1);
});

it("records without the coach when the demo fails, then sends that take once the demo is ready", async () => {
  mocks.getSentenceDemo.mockRejectedValueOnce(new Error("speech 500"));
  await mount();
  expect(text()).toContain("示範準備失敗。");
  expect(text()).not.toContain("speech 500");
  await record();
  expect(button("聽我的").disabled).toBe(false);
  expect(mocks.requestShadowingFeedback).not.toHaveBeenCalled();
  expect(buttons("再請教練聽一次")).toHaveLength(0);
  await click("重試");
  expect(mocks.getSentenceDemo).toHaveBeenCalledTimes(2);
  expect(text()).not.toContain("示範準備失敗。");
  expect(mocks.requestShadowingFeedback).not.toHaveBeenCalled();
  await click("再請教練聽一次");
  expect(mocks.requestShadowingFeedback).toHaveBeenCalledTimes(1);
  expect(text()).toContain("整句很流暢！");
});

it("waits for a demo that is still loading before asking the coach", async () => {
  const demo = deferred<Blob>();
  mocks.getSentenceDemo.mockReturnValue(demo.promise);
  await mount();
  expect(text()).toContain("正在準備示範…");
  await record();
  expect(text()).toContain("教練正在聽…");
  expect(mocks.requestShadowingFeedback).not.toHaveBeenCalled();
  await act(async () => demo.resolve(new Blob(["mp3"])));
  await flush();
  expect(mocks.getSentenceDemo).toHaveBeenCalledTimes(1);
  expect(mocks.requestShadowingFeedback).toHaveBeenCalledTimes(1);
  expect(text()).toContain("整句很流暢！");
});

it("stops waiting for the coach when the pending demo fails", async () => {
  const demo = deferred<Blob>();
  mocks.getSentenceDemo.mockReturnValue(demo.promise);
  await mount();
  await record();
  await act(async () => demo.reject(new Error("speech 500")));
  await flush();
  expect(text()).toContain("示範準備失敗。");
  expect(text()).not.toContain("教練正在聽…");
  expect(mocks.requestShadowingFeedback).not.toHaveBeenCalled();
});

it("aborts the previous demo request and releases its audio on a sentence change", async () => {
  await mount();
  expect(urls).toEqual(new Set(["blob:demo-1"]));
  await click("下一句");
  expect(mocks.getSentenceDemo.mock.calls.map((call) => call[2])).toEqual([first.english, second.english]);
  expect(mocks.getSentenceDemo.mock.calls[0][3].aborted).toBe(true);
  expect(mocks.getSentenceDemo.mock.calls[1][3].aborted).toBe(false);
  expect(urls).toEqual(new Set(["blob:demo-2"]));
});

it("replaces pending advice when she records again", async () => {
  const stale = deferred<ShadowingFeedback>();
  mocks.requestShadowingFeedback.mockReturnValueOnce(stale.promise);
  await mount();
  await record();
  await click("再錄一次");
  expect(mocks.requestShadowingFeedback.mock.calls[0][3].aborted).toBe(true);
  await act(async () => stale.resolve({ ...good, praise: "舊的稱讚" }));
  expect(text()).not.toContain("舊的稱讚");
  await click("停止");
  await finishTake(new Blob(["second take"]));
  expect(text()).toContain("整句很流暢！");
});

it("stops playback while recording", async () => {
  await mount();
  await click("聽示範");
  expect(host.querySelector("audio")!.getAttribute("src")).toBe("blob:demo-1");
  expect(button("聽示範").getAttribute("aria-pressed")).toBe("true");
  pause.mockClear();
  await click("錄音");
  expect(pause).toHaveBeenCalled();
  expect(button("聽示範").disabled).toBe(true);
  expect(button("聽示範").getAttribute("aria-pressed")).toBe("false");
});

it("plays her own take on request", async () => {
  await mount();
  await record();
  await click("聽我的");
  expect(host.querySelector("audio")!.getAttribute("src")).toBe("blob:take");
  expect(play).toHaveBeenCalledTimes(1);
});

it.each(["button", "escape"])("closes with the %s", async (how) => {
  await mount();
  const dialog = host.querySelector("dialog")!;
  expect(dialog.open).toBe(true);
  act(() => {
    if (how === "button") button("結束練習").click();
    else dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("works under StrictMode's repeated effects", async () => {
  act(() => root.render(<StrictMode><ShadowingPractice speech={speech} onClose={onClose} /></StrictMode>));
  await flush();
  const active = mocks.getSentenceDemo.mock.calls.filter((call) => !call[3].aborted);
  expect(active).toHaveLength(1);
  expect(urls.size).toBe(1);
  await record();
  expect(mocks.requestShadowingFeedback).toHaveBeenCalledTimes(1);
  expect(text()).toContain("整句很流暢！");
});

it("opens from the speech page after stopping other speech", async () => {
  const stopSpeaking = vi.fn();
  const context = { stopSpeaking } as unknown as SpeechContextType;
  const render = (disabled: boolean) => act(() => root.render(
    <SpeechContext value={context}><SpeechDemo style="dramatic" speech={speech} disabled={disabled} /></SpeechContext>,
  ));
  render(true);
  expect(button("跟讀練習").disabled).toBe(true);
  render(false);
  expect(mocks.getAllSpeechSentences).not.toHaveBeenCalled();
  await click("跟讀練習");
  await vi.waitFor(() => act(async () => expect(text()).toContain(first.english)));
  expect(stopSpeaking).toHaveBeenCalledTimes(1);
  expect(mocks.getSentenceDemo.mock.calls.at(-1)?.[4]).toBe("dramatic");
  await click("結束練習");
  expect(text()).not.toContain(first.english);
});
