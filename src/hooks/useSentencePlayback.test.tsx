import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSentencePlayback } from "./useSentencePlayback";
import { useSpeechStyle } from "./useSpeechStyle";

const mocks = vi.hoisted(() => ({
  ttsMode: "browser", ttsEngine: "openai",
  speakAsync: vi.fn(), stopSpeaking: vi.fn(), getPracticeAudio: vi.fn(),
}));
vi.mock("./useSpeechState", () => ({ useSpeechState: () => ({ ...mocks, isLoadingAudio: true }) }));
vi.mock("../services/speechDemo", () => mocks);

let root: Root;
let player: ReturnType<typeof useSentencePlayback>;
let reading: ReturnType<typeof useSpeechStyle>;

function Probe({ userId, id }: { userId: string; id: string }) {
  const speech = { userId, id, name: "Script", createdAt: new Date(), updatedAt: new Date() };
  const lines = ["a", "b"].map(key => ({
    ...speech, speechId: id, id: key, english: "Same words", chinese: "",
  }));
  const sentenceStyle = useSpeechStyle(speech);
  const result = useSentencePlayback(speech, lines, sentenceStyle[0]);
  useEffect(() => {
    reading = sentenceStyle;
    player = result;
  });
  return null;
}
function render(userId = "u", id = "s") {
  act(() => root.render(<Probe userId={userId} id={id} />));
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  vi.resetAllMocks();
  mocks.ttsMode = "browser";
  mocks.ttsEngine = "openai";
  mocks.speakAsync.mockImplementation(() => new Promise(() => {}));
  root = createRoot(document.createElement("div"));
  render();
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  localStorage.clear();
});

it("remembers a single style per user and script without synthesizing", () => {
  expect(reading[0]).toBe("natural");
  act(() => reading[1]("dramatic"));
  render("u", "other");
  expect(reading[0]).toBe("natural");
  render("other");
  expect(reading[0]).toBe("natural");
  render();
  expect(reading[0]).toBe("dramatic");
  expect(mocks.speakAsync).not.toHaveBeenCalled();
});

it("stops a single generation on a second click or script change, leaving natural playback alone", () => {
  act(() => player.toggleLine(0));
  expect(mocks.speakAsync.mock.calls[0][1].loadAudio).toBeUndefined();
  act(() => player.toggleLine(0));
  expect(mocks.stopSpeaking).toHaveBeenCalledOnce();
  act(() => reading[1]("dramatic"));
  act(() => player.toggleLine(1));
  const signal = new AbortController().signal;
  mocks.speakAsync.mock.calls[1][1].loadAudio(signal);
  expect(mocks.getPracticeAudio).toHaveBeenCalledWith("u", "s", "Same words", signal, "dramatic", expect.any(Function));
  act(() => mocks.getPracticeAudio.mock.calls[0][5]());
  expect(player.phase).toBe("generating");
  expect(player.index).toBe(1);
  render("other");
  expect(player.index).toBe(-1);
  expect(mocks.stopSpeaking).toHaveBeenCalledTimes(2);
});

it("ignores a stale completion and lets the failed line be retried", async () => {
  let finish!: () => void;
  mocks.speakAsync.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }))
    .mockRejectedValueOnce(new Error("offline"));
  act(() => player.toggleAll());
  await act(async () => player.navigate(1));
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(player.phase).toBe("failed");
  expect(player.all).toBe(false);
  await act(async () => { finish(); await vi.advanceTimersByTimeAsync(600); });
  expect(player.index).toBe(1);
  act(() => player.toggleLine(1));
  expect(player.phase).toBe("loading");
  expect(mocks.speakAsync).toHaveBeenCalledTimes(3);
});

it("plays both identical lines once and stops on a style switch", async () => {
  mocks.speakAsync.mockResolvedValueOnce(undefined);
  await act(async () => player.toggleAll());
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  expect(player.index).toBe(1);
  act(() => reading[1]("competition"));
  expect(player.all).toBe(false);
  expect(mocks.stopSpeaking).toHaveBeenCalledOnce();
  expect(mocks.speakAsync).toHaveBeenCalledTimes(2);
});

it("uses a legacy demo preference only when no reading preference was saved", () => {
  localStorage.setItem(JSON.stringify(["speechStyle", "u", "other", "demo"]), "dramatic");
  render("u", "other");
  expect(reading[0]).toBe("dramatic");
  act(() => reading[1]("natural"));
  render();
  render("u", "other");
  expect(reading[0]).toBe("natural");
});

it.each([
  ["api", "openai", true],
  ["api", "edge", false],
  ["browser", "openai", false],
])("routes natural %s/%s to shared clips only for the OpenAI engine", (mode, engine, shared) => {
  mocks.ttsMode = mode;
  mocks.ttsEngine = engine;
  render();
  act(() => player.toggleLine(0));
  const { loadAudio } = mocks.speakAsync.mock.calls[0][1];
  if (shared) {
    const signal = new AbortController().signal;
    loadAudio(signal);
    expect(mocks.getPracticeAudio).toHaveBeenCalledWith("u", "s", "Same words", signal, "natural", expect.any(Function));
  } else {
    expect(loadAudio).toBeUndefined();
  }
});

it("pauses in place, resumes, and keeps navigation silent while paused", () => {
  const control = vi.fn();
  act(() => player.toggleAll());
  mocks.speakAsync.mock.calls[0][1].onReady(control);
  act(() => player.togglePause());
  expect(control).toHaveBeenCalledWith(true);
  expect(player.all).toBe(true);
  act(() => player.togglePause());
  expect(control).toHaveBeenLastCalledWith(false);
  act(() => player.togglePause());
  act(() => player.navigate(1));
  act(() => vi.advanceTimersByTime(1000));
  expect(player.index).toBe(1);
  expect(player.paused).toBe(true);
  expect(mocks.speakAsync).toHaveBeenCalledOnce();
  act(() => player.togglePause());
  expect(mocks.speakAsync).toHaveBeenCalledTimes(2);
});

it("skips intermediate lines and cancels pending navigation on stop", () => {
  act(() => player.toggleAll());
  act(() => player.navigate(1));
  expect(mocks.stopSpeaking).toHaveBeenCalledOnce();
  act(() => vi.advanceTimersByTime(200));
  act(() => player.navigate(0));
  act(() => vi.advanceTimersByTime(299));
  expect(mocks.speakAsync).toHaveBeenCalledOnce();
  act(() => vi.advanceTimersByTime(1));
  expect(mocks.speakAsync).toHaveBeenCalledTimes(2);
  act(() => player.navigate(1));
  act(() => player.toggleAll());
  act(() => vi.advanceTimersByTime(500));
  expect(mocks.speakAsync).toHaveBeenCalledTimes(2);
});

it("holds a pending load and the gap between lines until resumed", async () => {
  act(() => player.toggleAll());
  act(() => player.togglePause());
  expect(mocks.stopSpeaking).toHaveBeenCalledOnce();
  mocks.speakAsync.mockResolvedValueOnce(undefined);
  await act(async () => player.togglePause());
  act(() => player.togglePause());
  act(() => vi.advanceTimersByTime(1000));
  expect(player.index).toBe(0);
  act(() => player.togglePause());
  act(() => vi.advanceTimersByTime(500));
  expect(player.index).toBe(1);
});

it("resumes only a lookup pause and reuses the current utterance", () => {
  const control = vi.fn();
  act(() => player.toggleAll());
  mocks.speakAsync.mock.calls[0][1].onReady(control);
  act(() => player.onLookupChange(true));
  act(() => player.onLookupChange(true));
  expect(player.paused).toBe(true);
  act(() => player.onLookupChange(false));
  expect(player.paused).toBe(false);
  expect(control.mock.calls).toEqual([[true], [false]]);
  expect(mocks.speakAsync).toHaveBeenCalledOnce();
  expect(mocks.stopSpeaking).not.toHaveBeenCalled();

  act(() => player.togglePause());
  act(() => player.onLookupChange(true));
  act(() => player.onLookupChange(false));
  expect(player.paused).toBe(true);
  expect(control).toHaveBeenCalledTimes(3);
});

it("releases a lookup pause on navigation and cancels the pending line", () => {
  act(() => player.toggleAll());
  act(() => player.onLookupChange(true));
  act(() => vi.advanceTimersByTime(1000));
  expect(mocks.stopSpeaking).toHaveBeenCalledOnce();
  expect(mocks.speakAsync).toHaveBeenCalledOnce();
  act(() => player.navigate(1));
  expect(player.paused).toBe(false);
  act(() => vi.advanceTimersByTime(300));
  expect(player.index).toBe(1);
  expect(mocks.speakAsync).toHaveBeenCalledTimes(2);
});
