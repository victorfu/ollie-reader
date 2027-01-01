import { StrictMode, act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RealtimeHandlers } from "../services/realtimeClient";
import type { SpeakingLesson, SpeakingSession, TranscriptEntry } from "../types/speakingLesson";

const m = vi.hoisted(() => ({
  connectRealtime: vi.fn(),
  createLessonRecorder: vi.fn(),
  createLevelMeter: vi.fn(),
  apiFetch: vi.fn(),
  saveSession: vi.fn(),
  uploadSessionAudio: vi.fn(),
  setSessionAudioPath: vi.fn(),
  getUserMedia: vi.fn(),
}));

vi.mock("../services/realtimeClient", () => ({ connectRealtime: m.connectRealtime }));
vi.mock("../utils/lessonRecorder", () => ({
  createLessonRecorder: m.createLessonRecorder,
  createLevelMeter: m.createLevelMeter,
}));
vi.mock("../utils/apiUtil", () => ({ apiFetch: m.apiFetch }));
vi.mock("../services/speakingLessonService", () => ({
  saveSession: m.saveSession,
  uploadSessionAudio: m.uploadSessionAudio,
  setSessionAudioPath: m.setSessionAudioPath,
}));

import { getPendingAudio, retryPendingAudio } from "../services/pendingSessionAudio";
import { WRAP_UP_NOTE } from "../utils/lessonPacing";
import { SAVE_TIMEOUT_MS, useSpeakingSession } from "./useSpeakingSession";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const min = (n: number) => n * 60_000;
const T0 = new Date("2026-11-28T10:00:00Z").getTime();

const lesson: SpeakingLesson = {
  id: "lesson-1",
  classIds: [],
  classDates: [],
  latestClassDate: "",
  category: "regular",
  titleEn: "Pets",
  sourceFileName: "x.pdf",
  pageCount: 5,
  pdfFileId: "pdf1",
  pageTexts: ["Hello", "A \n cat"],
  status: "ready",
  sessionCount: 0,
  topicCard: {
    summary: "pets",
    pages: [],
    keywords: [{ word: "adopt", meaningZh: "領養" }],
    segments: [
      { phase: "warmup", minutes: 3, pageIndexes: [0], questions: [{ text: "Hi?" }] },
      { phase: "picture-talk", minutes: 10, pageIndexes: [1, 2], questions: [{ text: "What do you see?" }] },
      { phase: "personal", minutes: 9, pageIndexes: [3], questions: [{ text: "Do you have a pet?" }] },
      { phase: "wrapup", minutes: 3, pageIndexes: [4], questions: [{ text: "What did you learn?" }] },
    ],
  },
};

interface FakeConn {
  handlers: RealtimeHandlers;
  startedAt: number;
  clientSecret: string;
  send: ReturnType<typeof vi.fn>;
  sendSystemNote: ReturnType<typeof vi.fn>;
  respondToTool: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

let conns: FakeConn[];
let noteSeq = 0;
let order: string[];
let micTrack: { stop: ReturnType<typeof vi.fn> };
let recorder: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; replaceTeacher: ReturnType<typeof vi.fn> };
let meter: { level: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };
let latest: ReturnType<typeof useSpeakingSession>;
let root: Root;
let mounted: boolean;
const audioBlob = new Blob(["audio"], { type: "audio/webm" });
const teacherStream = {} as MediaStream;

function Probe() {
  const hook = useSpeakingSession(lesson);
  useEffect(() => {
    latest = hook;
  });
  return null;
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
}
async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await flush();
}
async function startLive() {
  await act(async () => {
    await latest.start();
  });
  await act(async () => {
    conns[0].handlers.onTeacherAudioTrack(teacherStream);
  });
}
const conn = () => conns[conns.length - 1];
const saved = () => m.saveSession.mock.calls[0][0] as SpeakingSession;
const secretResponse = (secret: string) =>
  new Response(JSON.stringify({ clientSecret: secret, expiresAt: 0, model: "gpt-realtime-2.1" }), { status: 200 });

describe("useSpeakingSession", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    vi.clearAllMocks();
    conns = [];
    order = [];
    micTrack = { stop: vi.fn() };
    const mic = { getTracks: () => [micTrack], getAudioTracks: () => [micTrack] } as unknown as MediaStream;
    m.getUserMedia.mockImplementation(async () => {
      order.push("mic");
      return mic;
    });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: m.getUserMedia },
    });
    let n = 0;
    m.apiFetch.mockImplementation(async () => {
      order.push("secret");
      n += 1;
      return secretResponse(`ek_${n}`);
    });
    m.connectRealtime.mockImplementation(async (opts: { handlers: RealtimeHandlers; startedAt: number; clientSecret: string }) => {
      const c: FakeConn = {
        handlers: opts.handlers,
        startedAt: opts.startedAt,
        clientSecret: opts.clientSecret,
        send: vi.fn(),
        sendSystemNote: vi.fn(() => ++noteSeq),
        respondToTool: vi.fn(),
        close: vi.fn(),
      };
      conns.push(c);
      return c;
    });
    recorder = { start: vi.fn(), stop: vi.fn(async () => audioBlob), replaceTeacher: vi.fn() };
    m.createLessonRecorder.mockReturnValue(recorder);
    meter = { level: vi.fn(() => 0), close: vi.fn() };
    m.createLevelMeter.mockReturnValue(meter);
    m.saveSession.mockResolvedValue(undefined);
    m.uploadSessionAudio.mockResolvedValue("speaking-lessons/u/sessions/s.webm");
    m.setSessionAudioPath.mockResolvedValue(undefined);

    root = createRoot(document.createElement("div"));
    act(() => root.render(<Probe />));
    mounted = true;
  });

  afterEach(() => {
    if (mounted) act(() => root.unmount());
    vi.useRealTimers();
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
  });

  it("start requests mic with echoCancellation, noiseSuppression and autoGainControl true, then fetches a client secret", async () => {
    await startLive();
    expect(m.getUserMedia).toHaveBeenCalledWith({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    expect(order).toEqual(["mic", "secret"]);
    const [url, init] = m.apiFetch.mock.calls[0];
    expect(url).toContain("/api/openai/realtime-session");
    expect(init).toMatchObject({ method: "POST", includeAuthToken: true, includeAppCheckToken: true });
    expect(JSON.parse(init.body)).toEqual({
      clientSchedulesReplies: true,
      titleEn: "Pets",
      topicCard: lesson.topicCard,
      pageCount: 5,
      pageTexts: ["Hello", "A cat", "", "", ""],
    });
    expect(m.connectRealtime).toHaveBeenCalledWith(expect.objectContaining({ clientSecret: "ek_1", startedAt: T0 }));
    expect(latest.phase).toBe("live");
    expect(latest.sessionId).toMatch(/[0-9a-f-]{36}/);
    expect(m.createLessonRecorder).toHaveBeenCalledWith(expect.anything(), teacherStream);
    expect(recorder.start).toHaveBeenCalled();
  });

  it("starts on the first segment's first page, or the first non-skipped page when that one is skipped", async () => {
    await act(async () => {
      void latest.start();
    });
    expect(latest.currentPage).toBe(0);
    act(() => root.unmount());
    root = createRoot(document.createElement("div"));
    const skipFirst: SpeakingLesson = {
      ...lesson,
      topicCard: {
        ...lesson.topicCard!,
        pages: [{ pageIndex: 0, skip: true, visualDescription: "cover" }, { pageIndex: 1, skip: true, visualDescription: "toc" }],
      },
    };
    function SkipProbe() {
      const hook = useSpeakingSession(skipFirst);
      useEffect(() => {
        latest = hook;
      });
      return null;
    }
    act(() => root.render(<SkipProbe />));
    await act(async () => {
      void latest.start();
    });
    expect(latest.currentPage).toBe(2);
  });

  it('if getUserMedia rejects, no client secret is requested and phase is "error"', async () => {
    m.getUserMedia.mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"));
    await act(async () => {
      await latest.start();
    });
    expect(m.apiFetch).not.toHaveBeenCalled();
    expect(m.connectRealtime).not.toHaveBeenCalled();
    expect(latest.phase).toBe("error");
    expect(latest.error).toBeTruthy();
  });

  it.each([
    ["NotAllowedError", "mic-denied"],
    ["SecurityError", "mic-denied"],
    ["NotFoundError", "no-mic"],
    ["AbortError", "unknown"],
  ])("getUserMedia %s maps to errorKind %s", async (name, kind) => {
    m.getUserMedia.mockRejectedValueOnce(new DOMException("x", name));
    await act(async () => {
      await latest.start();
    });
    expect(latest.errorKind).toBe(kind);
  });

  it.each([
    [403, "not-allowed"],
    [401, "not-allowed"],
    [429, "quota"],
    [503, "unknown"],
  ])("a %i from the realtime-session API maps to errorKind %s", async (status, kind) => {
    m.apiFetch.mockResolvedValueOnce(new Response(JSON.stringify({ detail: "x" }), { status }));
    await act(async () => {
      await latest.start();
    });
    expect(latest.phase).toBe("error");
    expect(latest.errorKind).toBe(kind);
  });

  it("a network failure while minting the secret maps to errorKind network", async () => {
    m.apiFetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await act(async () => {
      await latest.start();
    });
    expect(latest.errorKind).toBe("network");
    expect(micTrack.stop).toHaveBeenCalled();
  });

  it("if the client secret request fails, the mic is released and phase is error", async () => {
    m.apiFetch.mockResolvedValueOnce(new Response(JSON.stringify({ detail: "no key" }), { status: 503 }));
    await act(async () => {
      await latest.start();
    });
    expect(latest.phase).toBe("error");
    expect(latest.error).toBe("no key");
    expect(micTrack.stop).toHaveBeenCalled();
    expect(m.connectRealtime).not.toHaveBeenCalled();
  });

  it("sends a system note at each segment boundary and at 25:00", async () => {
    await startLive();
    const notes = () => conn().sendSystemNote.mock.calls.map((c) => c[0] as string);
    expect(notes()).toHaveLength(1);
    expect(latest.segmentIndex).toBe(0);
    await advance(min(3));
    expect(notes()).toHaveLength(2);
    expect(notes()[1]).toContain("segment 2");
    expect(latest.segmentIndex).toBe(1);
    await advance(min(10));
    expect(notes()).toHaveLength(3);
    expect(notes()[2]).toContain("segment 3");
    await advance(min(9));
    expect(notes()).toHaveLength(4);
    expect(notes()[3]).toContain("segment 4");
    await advance(min(3) - 1000);
    expect(notes()).toHaveLength(4);
    await advance(1000);
    expect(notes()).toHaveLength(5);
    expect(notes()[4]).toBe(WRAP_UP_NOTE);
    expect(conn().close).not.toHaveBeenCalled();
  });

  const wrapUpSeq = () => {
    const calls = conn().sendSystemNote.mock.calls;
    const i = calls.findIndex((c) => c[0] === WRAP_UP_NOTE);
    return conn().sendSystemNote.mock.results[i].value as number;
  };

  it("after the 25:00 note, ends when the teacher's next spoken response finishes and she is quiet", async () => {
    await startLive();
    await advance(min(25));
    act(() => conn().handlers.onResponseDone({ spoke: false, noteSeq: wrapUpSeq() }));
    await advance(1000);
    expect(conn().close).not.toHaveBeenCalled();
    meter.level.mockReturnValue(0.6);
    await advance(200);
    act(() => conn().handlers.onResponseDone({ spoke: true, noteSeq: wrapUpSeq() }));
    await advance(1000);
    expect(conn().close).not.toHaveBeenCalled();
    meter.level.mockReturnValue(0);
    await advance(2000);
    expect(conn().close).toHaveBeenCalled();
    expect(latest.phase).toBe("saved");
  });

  it("a spoken response created before the 25:00 note does not end the lesson", async () => {
    await startLive();
    await advance(min(25));
    const before = wrapUpSeq() - 1;
    act(() => conn().handlers.onResponseDone({ spoke: true, noteSeq: before }));
    await advance(10_000);
    expect(conn().close).not.toHaveBeenCalled();
    act(() => conn().handlers.onResponseDone({ spoke: true, noteSeq: wrapUpSeq() }));
    await advance(2000);
    expect(conn().close).toHaveBeenCalled();
  });

  it("without a level meter, waits about 3 s after the goodbye is generated before ending", async () => {
    m.createLevelMeter.mockImplementation(() => {
      throw new Error("no AudioContext");
    });
    await startLive();
    await advance(min(25));
    act(() => conn().handlers.onResponseDone({ spoke: true, noteSeq: wrapUpSeq() }));
    await advance(2000);
    expect(conn().close).not.toHaveBeenCalled();
    await advance(1000);
    expect(conn().close).toHaveBeenCalled();
  });

  it("a reconnect after the 25:00 note repeats the wrap-up note on the new connection", async () => {
    await startLive();
    await advance(min(25));
    act(() => conn().handlers.onDisconnected("failed"));
    await act(async () => {
      await latest.reconnect();
    });
    const notes = conn().sendSystemNote.mock.calls.map((c) => c[0] as string);
    expect(notes[notes.length - 1]).toBe(WRAP_UP_NOTE);
    act(() => conn().handlers.onResponseDone({ spoke: true, noteSeq: wrapUpSeq() }));
    await advance(2000);
    expect(conn().close).toHaveBeenCalled();
  });

  it("after the 25:00 note, ends at 27:00 if the teacher never finishes", async () => {
    await startLive();
    await advance(min(27) - 1000);
    expect(conn().close).not.toHaveBeenCalled();
    await advance(1000);
    expect(conn().close).toHaveBeenCalled();
  });

  it("force-closes the connection at 30:00 even if document.hidden is true", async () => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    await startLive();
    // A hidden tab may not run timers for a long time; the next tick must still see wall-clock time.
    vi.setSystemTime(T0 + min(30));
    await advance(1000);
    expect(conn().close).toHaveBeenCalled();
    expect(micTrack.stop).toHaveBeenCalled();
    expect(meter.close).toHaveBeenCalled();
    expect(m.saveSession).toHaveBeenCalled();
  });

  it("end() closes the connection and stops mic tracks", async () => {
    await startLive();
    await act(async () => {
      await latest.end();
    });
    expect(conn().close).toHaveBeenCalledTimes(1);
    expect(micTrack.stop).toHaveBeenCalled();
    expect(meter.close).toHaveBeenCalled();
    expect(recorder.stop).toHaveBeenCalled();
    expect(latest.phase).toBe("saved");
  });

  it("unmount closes the connection, stops mic tracks and still saves the transcript", async () => {
    await startLive();
    act(() => conn().handlers.onStudentTranscript({ speaker: "student", text: "Hello", startMs: 0, endMs: 500 }));
    act(() => root.unmount());
    mounted = false;
    expect(conn().close).toHaveBeenCalled();
    expect(micTrack.stop).toHaveBeenCalled();
    expect(meter.close).toHaveBeenCalled();
    await flush();
    expect(m.saveSession).toHaveBeenCalledTimes(1);
    expect(saved().transcript).toHaveLength(1);
  });

  it("pagehide closes the connection and stops mic tracks", async () => {
    await startLive();
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(conn().close).toHaveBeenCalled();
    expect(micTrack.stop).toHaveBeenCalled();
    await flush();
    expect(m.saveSession).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
    mounted = false;
    await flush();
    expect(m.saveSession).toHaveBeenCalledTimes(1);
  });

  it("show_page tool call sets currentPage and responds to the tool; mark_recast appends a Recast", async () => {
    await startLive();
    act(() => conn().handlers.onToolCall("show_page", { pageIndex: 3 }, "c1"));
    expect(latest.currentPage).toBe(3);
    expect(conn().respondToTool).toHaveBeenCalledWith("c1", { ok: true, pageIndex: 3 });
    act(() => conn().handlers.onToolCall("show_page", { pageIndex: 99 }, "c2"));
    expect(latest.currentPage).toBe(3);
    expect(conn().respondToTool).toHaveBeenCalledWith("c2", { ok: false });

    await advance(5000);
    act(() => conn().handlers.onToolCall("mark_recast", { said: "I go zoo", better: "I went to the zoo" }, "c3"));
    expect(conn().respondToTool).toHaveBeenCalledWith("c3", { ok: true });
    await act(async () => {
      await latest.end();
    });
    expect(saved().corrections).toEqual([{ said: "I go zoo", better: "I went to the zoo", atMs: 5000 }]);
  });

  it("tracks the last exchange, student speaking, and teacher level from the analyser", async () => {
    await startLive();
    act(() => conn().handlers.onStudentSpeaking(true));
    expect(latest.studentSpeaking).toBe(true);
    act(() => conn().handlers.onStudentSpeaking(false));
    expect(latest.studentSpeaking).toBe(false);
    meter.level.mockReturnValue(0.5);
    await advance(200);
    expect(latest.teacherLevel).toBeCloseTo(0.5, 1);
    act(() => conn().handlers.onTeacherTranscript({ speaker: "teacher", text: "Hi there!", startMs: 0, endMs: 0 }));
    act(() => conn().handlers.onStudentTranscript({ speaker: "student", text: "Hello", startMs: 0, endMs: 0 }));
    expect(latest.lastExchange).toEqual({ teacher: "Hi there!", student: "Hello" });
  });

  it("on end: saveSession is called with transcript + computeStats output, then audio is uploaded and setSessionAudioPath called", async () => {
    await startLive();
    const student: TranscriptEntry = { speaker: "student", text: "We adopted a cat.", startMs: 1000, endMs: 3000 };
    act(() => conn().handlers.onStudentTranscript(student));
    await advance(min(1));
    await act(async () => {
      await latest.end();
    });
    const session = saved();
    expect(session).toMatchObject({
      id: latest.sessionId,
      lessonId: "lesson-1",
      model: "gpt-realtime-2.1",
      studentSpeakingSec: 2,
      studentUtteranceCount: 1,
      keywordsUsed: ["adopt"],
      transcript: [student],
      corrections: [],
      durationSec: 60,
    });
    expect(session.startedAt).toEqual(new Date(T0));
    const saveOrder = m.saveSession.mock.invocationCallOrder[0];
    const stopOrder = recorder.stop.mock.invocationCallOrder[0];
    const uploadOrder = m.uploadSessionAudio.mock.invocationCallOrder[0];
    const pathOrder = m.setSessionAudioPath.mock.invocationCallOrder[0];
    expect(stopOrder).toBeLessThan(saveOrder);
    expect(saveOrder).toBeLessThan(uploadOrder);
    expect(uploadOrder).toBeLessThan(pathOrder);
    expect(m.uploadSessionAudio).toHaveBeenCalledWith(session.id, audioBlob);
    expect(m.setSessionAudioPath).toHaveBeenCalledWith(session.id, "speaking-lessons/u/sessions/s.webm");
    expect(latest.phase).toBe("saved");
  });

  it("if audio upload fails, the session is still saved, the blob is in getPendingAudio(sessionId), and retryPendingAudio succeeds later", async () => {
    m.uploadSessionAudio.mockRejectedValueOnce(new Error("network"));
    await startLive();
    await act(async () => {
      await latest.end();
    });
    const id = latest.sessionId!;
    expect(m.saveSession).toHaveBeenCalled();
    expect(m.setSessionAudioPath).not.toHaveBeenCalled();
    expect(latest.phase).toBe("saved");
    expect(getPendingAudio(id)).toBe(audioBlob);

    vi.useRealTimers();
    await expect(retryPendingAudio(id)).resolves.toBe("speaking-lessons/u/sessions/s.webm");
    expect(m.setSessionAudioPath).toHaveBeenCalledWith(id, "speaking-lessons/u/sessions/s.webm");
    expect(getPendingAudio(id)).toBeUndefined();
  });

  it('onDisconnected("failed") sets phase "reconnecting"; reconnect() mints a new secret, reconnects, and sends a system note with the current segment and the last 6 transcript lines; the 30:00 cap still counts from the original start', async () => {
    await startLive();
    for (let i = 0; i < 8; i++) {
      const entry: TranscriptEntry = { speaker: i % 2 ? "student" : "teacher", text: `line ${i}`, startMs: i * 1000, endMs: i * 1000 + 500 };
      act(() => (i % 2 ? conn().handlers.onStudentTranscript(entry) : conn().handlers.onTeacherTranscript(entry)));
    }
    await advance(min(4));
    const first = conn();
    act(() => first.handlers.onDisconnected("failed"));
    expect(latest.phase).toBe("reconnecting");

    await act(async () => {
      await latest.reconnect();
    });
    expect(first.close).toHaveBeenCalled();
    expect(m.apiFetch).toHaveBeenCalledTimes(2);
    expect(conns).toHaveLength(2);
    expect(conn().clientSecret).toBe("ek_2");
    expect(conn().startedAt).toBe(T0);
    expect(latest.phase).toBe("live");
    const note = conn().sendSystemNote.mock.calls[0][0] as string;
    expect(note).toContain("segment 2");
    expect(note).not.toContain("line 1");
    for (let i = 2; i < 8; i++) expect(note).toContain(`line ${i}`);
    expect(micTrack.stop).not.toHaveBeenCalled();

    act(() => conn().handlers.onTeacherAudioTrack(teacherStream));
    expect(recorder.replaceTeacher).toHaveBeenCalledWith(teacherStream);
    expect(m.createLessonRecorder).toHaveBeenCalledTimes(1);

    vi.setSystemTime(T0 + min(30));
    await advance(1000);
    expect(conn().close).toHaveBeenCalled();
    expect(micTrack.stop).toHaveBeenCalled();
  });

  it("still updates state under StrictMode's mount/unmount/mount", async () => {
    act(() => root.unmount());
    root = createRoot(document.createElement("div"));
    act(() =>
      root.render(
        <StrictMode>
          <Probe />
        </StrictMode>,
      ),
    );
    await startLive();
    expect(latest.phase).toBe("live");
  });

  it("stores the recording offset (recorder start relative to the lesson clock) on the session", async () => {
    await act(async () => {
      await latest.start();
    });
    await advance(1200);
    await act(async () => {
      conns[0].handlers.onTeacherAudioTrack(teacherStream);
    });
    await act(async () => {
      await latest.end();
    });
    expect(saved().recordingOffsetMs).toBe(1200);
  });

  it("stops the recorder before awaiting saveSession", async () => {
    let resolveSave!: () => void;
    m.saveSession.mockReturnValueOnce(new Promise<void>((r) => (resolveSave = r)));
    await startLive();
    let ended = false;
    act(() => {
      void latest.end().then(() => {
        ended = true;
      });
    });
    await flush();
    expect(m.saveSession).toHaveBeenCalled();
    expect(recorder.stop).toHaveBeenCalled();
    expect(recorder.stop.mock.invocationCallOrder[0]).toBeLessThan(m.saveSession.mock.invocationCallOrder[0]);
    expect(latest.phase).toBe("saving");
    resolveSave();
    await flush();
    expect(ended).toBe(true);
    expect(latest.phase).toBe("saved");
  });

  it("if saveSession rejects, phase is error with saveFailed, and retrySave saves then uploads audio", async () => {
    m.saveSession.mockRejectedValueOnce(new Error("unavailable"));
    await startLive();
    act(() => conn().handlers.onStudentTranscript({ speaker: "student", text: "Hello", startMs: 0, endMs: 500 }));
    await act(async () => {
      await latest.end();
    });
    expect(latest.phase).toBe("error");
    expect(latest.saveFailed).toBe(true);
    expect(latest.error).toBeTruthy();
    const id = latest.sessionId;
    expect(id).toBeTruthy();
    expect(m.uploadSessionAudio).not.toHaveBeenCalled();

    await act(async () => {
      await latest.retrySave();
    });
    expect(m.saveSession).toHaveBeenCalledTimes(2);
    const retried = m.saveSession.mock.calls[1][0] as SpeakingSession;
    expect(retried.id).toBe(id);
    expect(retried.transcript).toHaveLength(1);
    expect(m.uploadSessionAudio).toHaveBeenCalledWith(id, audioBlob);
    expect(m.setSessionAudioPath).toHaveBeenCalledWith(id, "speaking-lessons/u/sessions/s.webm");
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(latest.phase).toBe("saved");
    expect(latest.saveFailed).toBe(false);
    expect(latest.error).toBeUndefined();
  });

  it("if saveSession never resolves, phase leaves saving after the timeout with saveFailed", async () => {
    m.saveSession.mockReturnValueOnce(new Promise<void>(() => undefined));
    await startLive();
    act(() => {
      void latest.end();
    });
    await flush();
    expect(latest.phase).toBe("saving");
    await advance(SAVE_TIMEOUT_MS);
    expect(latest.phase).toBe("error");
    expect(latest.saveFailed).toBe(true);
    await act(async () => {
      await latest.retrySave();
    });
    expect(latest.phase).toBe("saved");
    expect(m.uploadSessionAudio).toHaveBeenCalled();
  });

  it("a best-effort save on pagehide that fails can be retried", async () => {
    m.saveSession.mockRejectedValueOnce(new Error("offline"));
    await startLive();
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await flush();
    expect(latest.saveFailed).toBe(true);
    await act(async () => {
      await latest.retrySave();
    });
    expect(latest.phase).toBe("saved");
  });

  it("the 30:00 cap also ends a lesson stuck in reconnecting", async () => {
    await startLive();
    act(() => conn().handlers.onDisconnected("failed"));
    vi.setSystemTime(T0 + min(30));
    await advance(1000);
    expect(conn().close).toHaveBeenCalled();
    expect(micTrack.stop).toHaveBeenCalled();
    expect(latest.phase).toBe("saved");
  });
});
