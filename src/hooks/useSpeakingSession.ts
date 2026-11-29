import { useEffect, useState } from "react";
import { API_BASE_URL, REALTIME_SESSION_PATH } from "../constants/api";
import { connectRealtime, type RealtimeConnection, type RealtimeHandlers } from "../services/realtimeClient";
import { setPendingAudio } from "../services/pendingSessionAudio";
import { saveSession, setSessionAudioPath, uploadSessionAudio } from "../services/speakingLessonService";
import type { Recast, SpeakingLesson, SpeakingSession, TopicCard, TranscriptEntry } from "../types/speakingLesson";
import { teacherPageTexts } from "../../server/src/shared/speakingLesson";
import { apiFetch } from "../utils/apiUtil";
import {
  AUTO_END_AT_MS,
  HARD_CAP_MS,
  WRAP_UP_AT_MS,
  WRAP_UP_NOTE,
  buildReconnectNote,
  buildSegmentNote,
  computeStats,
  segmentAt,
} from "../utils/lessonPacing";
import { createLessonRecorder, createLevelMeter, type LessonRecorder, type LevelMeter } from "../utils/lessonRecorder";
import { logger } from "../utils/logger";

export type SessionPhase = "idle" | "connecting" | "live" | "reconnecting" | "ending" | "saving" | "saved" | "error";
/** Why starting (or reconnecting) failed, so the classroom can show a matching, translated hint. */
export type SessionErrorKind = "mic-denied" | "no-mic" | "not-allowed" | "quota" | "not-ready" | "network" | "unknown";

export interface SpeakingSessionState {
  phase: SessionPhase;
  segmentIndex: number;
  currentPage: number;
  lastExchange: { teacher?: string; student?: string };
  studentSpeaking: boolean;
  teacherLevel: number;
  sessionId?: string;
  /** Diagnostic detail for logs; never shown to the child. */
  error?: string;
  errorKind?: SessionErrorKind;
  /** The session could not be saved; `retrySave()` tries again with the same transcript and audio. */
  saveFailed: boolean;
}

const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
};
const TICK_MS = 1000;
const LEVEL_POLL_MS = 100;
/** Analyser level above which the teacher counts as speaking. */
const TEACHER_SPEAKING_LEVEL = 0.05;
/** After the wrap-up reply, wait for this much teacher silence so the goodbye is not cut off. */
const QUIET_BEFORE_END_MS = 1500;
/** Without a level meter we cannot hear the goodbye finish; wait this long after the reply is generated. */
const NO_METER_GOODBYE_MS = 3000;
/** Give a late wrap-up note (e.g. after a reconnect) at least this long before auto-ending. */
const MIN_WRAP_UP_WINDOW_MS = 60_000;
/** Firestore writes never settle while offline; give up waiting after this and offer a retry. */
export const SAVE_TIMEOUT_MS = 20_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Saving the session timed out")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

class SessionStartError extends Error {
  readonly kind: SessionErrorKind;
  constructor(kind: SessionErrorKind, message: string) {
    super(message);
    this.name = "SessionStartError";
    this.kind = kind;
  }
}

function kindForStatus(status: number): SessionErrorKind {
  if (status === 401 || status === 403) return "not-allowed";
  if (status === 429) return "quota";
  return "unknown";
}

async function requestClientSecret(lesson: SpeakingLesson, topicCard: TopicCard): Promise<{ clientSecret: string; model: string }> {
  let response: Response;
  try {
    response = await fetchClientSecret(lesson, topicCard);
  } catch (err) {
    // fetch rejects with a TypeError when the network is down.
    if (err instanceof TypeError) throw new SessionStartError("network", err.message);
    throw err;
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result.clientSecret !== "string" || !result.clientSecret) {
    throw new SessionStartError(kindForStatus(response.status), String(result.detail || `Realtime session request failed (${response.status})`));
  }
  return { clientSecret: result.clientSecret, model: String(result.model ?? "") };
}

function fetchClientSecret(lesson: SpeakingLesson, topicCard: TopicCard): Promise<Response> {
  return apiFetch(`${API_BASE_URL}${REALTIME_SESSION_PATH}`, {
    method: "POST",
    includeAuthToken: true,
    includeAppCheckToken: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientSchedulesReplies: true,
      titleEn: lesson.titleEn,
      topicCard,
      pageCount: lesson.pageCount,
      pageTexts: teacherPageTexts(lesson.pageTexts, topicCard, lesson.pageCount),
    }),
  });
}

function micErrorKind(err: unknown): SessionErrorKind {
  const name = err instanceof Error || err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "mic-denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "no-mic";
  return "unknown";
}

const errorKind = (err: unknown): SessionErrorKind => (err instanceof SessionStartError ? err.kind : err instanceof TypeError ? "network" : "unknown");
const errorMessage = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/** The first segment's first page, unless it is skipped or out of range; then the first non-skipped page. */
function initialPage(card: TopicCard, pageCount: number): number {
  const skipped = new Set(card.pages.filter((p) => p.skip).map((p) => p.pageIndex));
  const usable = (i: number | undefined): i is number => i !== undefined && i >= 0 && i < pageCount && !skipped.has(i);
  const first = card.segments[0]?.pageIndexes[0];
  if (usable(first)) return first;
  for (let i = 0; i < pageCount; i++) if (!skipped.has(i)) return i;
  return 0;
}

/** One lesson attempt. Everything that holds a connection, mic or AudioContext lives here. */
interface Run {
  sessionId: string;
  topicCard: TopicCard;
  model: string;
  /** Set once connected; wall-clock origin for pacing and transcript times. Never reset by a reconnect. */
  startedAt?: number;
  mic?: MediaStream;
  conn?: RealtimeConnection;
  /** Bumped per connection so late events from a replaced connection are ignored. */
  connId: number;
  recorder?: LessonRecorder;
  /** Wall-clock time the recorder started; the audio's zero point. */
  recorderStartedAt?: number;
  meter?: LevelMeter;
  tickTimer?: ReturnType<typeof setInterval>;
  levelTimer?: ReturnType<typeof setInterval>;
  transcript: TranscriptEntry[];
  corrections: Recast[];
  notifiedSegment: number;
  wrapUpSentAt?: number;
  /** Id of the wrap-up note; only a spoken response created after it counts as the goodbye. */
  wrapUpNoteSeq?: number;
  /** Wall-clock time the goodbye response finished generating. */
  wrapUpReplyDoneAt?: number;
  teacherSpeaking: boolean;
  teacherSpeakingSince?: number;
  teacherQuietSince?: number;
  lastLevel: number;
  reconnecting: boolean;
  /** end/abort has begun; no more state changes, sends, or saves from this run. */
  finished: boolean;
}

type StateSetter = (update: (prev: SpeakingSessionState) => SpeakingSessionState) => void;

const INITIAL_STATE: SpeakingSessionState = {
  phase: "idle",
  segmentIndex: 0,
  currentPage: 0,
  lastExchange: {},
  studentSpeaking: false,
  teacherLevel: 0,
  saveFailed: false,
};

/** Releases every resource that costs money or touches the child's mic. Idempotent. */
function releaseRun(run: Run): void {
  clearInterval(run.tickTimer);
  clearInterval(run.levelTimer);
  run.conn?.close();
  run.mic?.getTracks().forEach((t) => t.stop());
  run.meter?.close();
}

/** Lesson logic, free of React so the hook stays a thin binding. */
class SessionController {
  private lesson: SpeakingLesson;
  private run?: Run;
  /** A finished lesson whose save failed; kept so nothing the child said is lost. */
  private pendingSave?: { run: Run; session: SpeakingSession; blob: Promise<Blob | undefined> };
  private saving = false;
  private mounted = true;
  private readonly setState: StateSetter;

  constructor(lesson: SpeakingLesson, setState: StateSetter) {
    this.lesson = lesson;
    this.setState = setState;
  }

  private patch(partial: Partial<SpeakingSessionState>, run?: Run): void {
    this.replaceState((prev) => ({ ...prev, ...partial }), run);
  }

  /** setState guarded so a run never writes after unmount or after it was replaced. */
  private replaceState(update: (prev: SpeakingSessionState) => SpeakingSessionState, run?: Run): void {
    if (!this.mounted || (run && run !== this.run)) return;
    this.setState(update);
  }

  private phase: SessionPhase = "idle";
  private setPhase(phase: SessionPhase, run?: Run, extra: Partial<SpeakingSessionState> = {}): void {
    if (run && run !== this.run) return;
    this.phase = phase;
    this.patch({ phase, ...extra });
  }

  private now(run: Run): number {
    return Date.now() - (run.startedAt ?? Date.now());
  }

  async start(): Promise<void> {
    if (this.run && !this.run.finished) return;
    // Starting over would orphan an unsaved lesson; the UI offers retrySave() instead.
    if (this.pendingSave) return;
    const topicCard = this.lesson.topicCard;
    if (!topicCard) {
      this.setPhase("error", undefined, { error: "Lesson has no topic card", errorKind: "not-ready" });
      return;
    }
    const run: Run = {
      sessionId: crypto.randomUUID(),
      topicCard,
      model: "",
      connId: 0,
      transcript: [],
      corrections: [],
      notifiedSegment: 0,
      teacherSpeaking: false,
      lastLevel: 0,
      reconnecting: false,
      finished: false,
    };
    this.run = run;
    this.replaceState(() => ({
      ...INITIAL_STATE,
      phase: "connecting",
      currentPage: initialPage(topicCard, this.lesson.pageCount),
      sessionId: run.sessionId,
    }));
    this.phase = "connecting";

    // Mic first: no client secret (and no spend) unless the child can actually talk.
    try {
      run.mic = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
    } catch (err) {
      if (run.finished) return;
      run.finished = true;
      const name = err instanceof Error || err instanceof DOMException ? err.name : "unknown";
      logger.warn("Microphone unavailable", name);
      this.setPhase("error", run, { error: `Microphone unavailable (${name})`, errorKind: micErrorKind(err) });
      return;
    }
    if (run.finished) {
      releaseRun(run);
      return;
    }

    try {
      const secret = await requestClientSecret(this.lesson, topicCard);
      if (run.finished) return;
      run.model = secret.model;
      const startedAt = Date.now();
      const connId = ++run.connId;
      const conn = await connectRealtime({ clientSecret: secret.clientSecret, mic: run.mic, handlers: this.handlers(run, connId), startedAt });
      if (run.finished) {
        conn.close();
        return;
      }
      run.conn = conn;
      run.startedAt = startedAt;
    } catch (err) {
      if (run.finished) return;
      run.finished = true;
      releaseRun(run);
      void run.recorder?.stop();
      logger.warn("Could not start realtime lesson", err instanceof Error ? err.name : "unknown");
      this.setPhase("error", run, { error: errorMessage(err, "Could not connect to the teacher"), errorKind: errorKind(err) });
      return;
    }

    run.conn.sendSystemNote(buildSegmentNote(0, topicCard.segments));
    run.tickTimer = setInterval(() => this.tick(run), TICK_MS);
    run.levelTimer = setInterval(() => this.pollLevel(run), LEVEL_POLL_MS);
    this.setPhase("live", run);
  }

  async end(): Promise<void> {
    const run = this.run;
    if (!run || run.finished) return;
    run.finished = true;
    releaseRun(run);
    if (run.startedAt === undefined) {
      void run.recorder?.stop();
      this.setPhase("idle", run);
      return;
    }
    this.setPhase("ending", run, { studentSpeaking: false, teacherLevel: 0 });
    // Stop recording first so a slow or hanging save never keeps recording silence.
    const blob = this.stopRecorder(run);
    await this.persist(run, this.buildSession(run), blob);
  }

  /** Unmount / pagehide: release everything now, save best-effort without blocking unload. */
  abort(): void {
    const run = this.run;
    if (!run || run.finished) return;
    run.finished = true;
    releaseRun(run);
    if (run.startedAt === undefined) {
      void run.recorder?.stop();
      return;
    }
    const blob = this.stopRecorder(run);
    void this.persist(run, this.buildSession(run), blob);
  }

  /** Retry a failed save with the same session and recording, then run the audio chain. */
  async retrySave(): Promise<void> {
    const pending = this.pendingSave;
    if (!pending) return;
    await this.persist(pending.run, pending.session, pending.blob);
  }

  private stopRecorder(run: Run): Promise<Blob | undefined> {
    return run.recorder ? run.recorder.stop() : Promise.resolve(undefined);
  }

  /** saveSession (with timeout) → upload → setSessionAudioPath. On save failure the lesson is kept for retrySave. */
  private async persist(run: Run, session: SpeakingSession, blob: Promise<Blob | undefined>): Promise<void> {
    if (this.saving) return;
    this.saving = true;
    try {
      this.setPhase("saving", run, { saveFailed: false, error: undefined, errorKind: undefined });
      try {
        await withTimeout(saveSession(session), SAVE_TIMEOUT_MS);
      } catch (err) {
        this.pendingSave = { run, session, blob };
        logger.error("Saving speaking session failed", err instanceof Error ? err.name : "unknown");
        this.setPhase("error", run, { saveFailed: true, error: errorMessage(err, "Saving the session failed") });
        return;
      }
      this.pendingSave = undefined;
      await this.saveAudio(run.sessionId, await blob);
      this.setPhase("saved", run);
    } finally {
      this.saving = false;
    }
  }

  async reconnect(): Promise<void> {
    const run = this.run;
    if (!run || run.finished || run.reconnecting || this.phase !== "reconnecting" || !run.mic || run.startedAt === undefined) return;
    run.reconnecting = true;
    this.patch({ error: undefined, errorKind: undefined }, run);
    run.conn?.close();
    run.conn = undefined;
    try {
      const secret = await requestClientSecret(this.lesson, run.topicCard);
      if (run.finished) return;
      const connId = ++run.connId;
      const conn = await connectRealtime({ clientSecret: secret.clientSecret, mic: run.mic, handlers: this.handlers(run, connId), startedAt: run.startedAt });
      if (run.finished) {
        conn.close();
        return;
      }
      run.conn = conn;
      const segment = segmentAt(this.now(run), run.topicCard.segments);
      run.notifiedSegment = segment;
      conn.sendSystemNote(buildReconnectNote(segment, run.topicCard.segments, run.transcript));
      // The new session never saw the wrap-up note; repeat it so the goodbye still happens.
      if (run.wrapUpSentAt !== undefined && run.wrapUpReplyDoneAt === undefined) run.wrapUpNoteSeq = conn.sendSystemNote(WRAP_UP_NOTE);
      this.setPhase("live", run, { segmentIndex: segment });
    } catch (err) {
      logger.warn("Reconnect failed", err instanceof Error ? err.name : "unknown");
      this.patch({ error: errorMessage(err, "Reconnect failed"), errorKind: errorKind(err) }, run);
    } finally {
      run.reconnecting = false;
    }
  }

  setCurrentPage(index: number): void {
    const last = Math.max(0, this.lesson.pageCount - 1);
    this.patch({ currentPage: Math.min(last, Math.max(0, Math.round(index))) });
  }

  setLesson(lesson: SpeakingLesson): void {
    this.lesson = lesson;
  }

  mount(): void {
    this.mounted = true;
  }

  unmount(): void {
    this.abort();
    this.mounted = false;
  }

  private buildSession(run: Run): SpeakingSession {
    const startedAt = run.startedAt ?? Date.now();
    const endedAt = Date.now();
    const transcript = [...run.transcript].sort((a, b) => a.startMs - b.startMs);
    const keywords = run.topicCard.keywords.map((k) => k.word);
    return {
      id: run.sessionId,
      lessonId: this.lesson.id,
      startedAt: new Date(startedAt),
      endedAt: new Date(endedAt),
      durationSec: Math.round((endedAt - startedAt) / 1000),
      ...computeStats(transcript, keywords),
      transcript,
      corrections: [...run.corrections],
      // The recorder starts when the teacher's audio arrives, a moment after the lesson clock.
      recordingOffsetMs: run.recorderStartedAt === undefined ? undefined : Math.max(0, run.recorderStartedAt - startedAt),
      model: run.model,
    };
  }

  /** upload → set path. A failed upload is kept in memory for retryPendingAudio. */
  private async saveAudio(sessionId: string, blob: Blob | undefined): Promise<void> {
    if (!blob || blob.size === 0) return;
    try {
      const path = await uploadSessionAudio(sessionId, blob);
      await setSessionAudioPath(sessionId, path);
    } catch (err) {
      setPendingAudio(sessionId, blob);
      logger.warn("Session audio upload failed; kept in memory for retry", err instanceof Error ? err.name : "unknown");
    }
  }

  private tick(run: Run): void {
    if (run.finished || run.startedAt === undefined) return;
    const elapsed = this.now(run);
    if (elapsed >= HARD_CAP_MS) {
      void this.end();
      return;
    }
    if (run.wrapUpSentAt !== undefined) {
      const deadline = Math.max(AUTO_END_AT_MS, run.wrapUpSentAt + MIN_WRAP_UP_WINDOW_MS);
      if (elapsed >= deadline || this.goodbyeFinished(run)) {
        void this.end();
        return;
      }
    }
    const segments = run.topicCard.segments;
    const segment = segmentAt(elapsed, segments);
    if (this.phase !== "live" || !run.conn) {
      this.patch({ segmentIndex: segment }, run);
      return;
    }
    if (segment > run.notifiedSegment) {
      run.notifiedSegment = segment;
      run.conn.sendSystemNote(buildSegmentNote(segment, segments));
      this.patch({ segmentIndex: segment }, run);
    }
    if (elapsed >= WRAP_UP_AT_MS && run.wrapUpSentAt === undefined) {
      run.wrapUpSentAt = elapsed;
      run.wrapUpNoteSeq = run.conn.sendSystemNote(WRAP_UP_NOTE);
    }
  }

  /** The goodbye was generated and has (as far as we can tell) finished playing. */
  private goodbyeFinished(run: Run): boolean {
    const doneAt = run.wrapUpReplyDoneAt;
    if (doneAt === undefined) return false;
    const now = Date.now();
    if (!run.meter) return now - doneAt >= NO_METER_GOODBYE_MS;
    if (run.teacherSpeaking) return false;
    return now - Math.max(run.teacherQuietSince ?? 0, doneAt) >= QUIET_BEFORE_END_MS;
  }

  private pollLevel(run: Run): void {
    if (run.finished) return;
    const level = run.meter?.level() ?? 0;
    const speaking = level > TEACHER_SPEAKING_LEVEL;
    const now = Date.now();
    if (speaking && !run.teacherSpeaking) run.teacherSpeakingSince ??= this.now(run);
    if (!speaking && run.teacherSpeaking) run.teacherQuietSince = now;
    run.teacherSpeaking = speaking;
    const rounded = Math.round(level * 20) / 20;
    if (rounded !== run.lastLevel) {
      run.lastLevel = rounded;
      this.patch({ teacherLevel: rounded }, run);
    }
  }

  private handlers(run: Run, connId: number): RealtimeHandlers {
    const active = () => !run.finished && run.connId === connId && this.run === run;
    return {
      onTeacherAudioTrack: (stream) => {
        if (!active() || !run.mic) return;
        try {
          if (run.recorder) run.recorder.replaceTeacher(stream);
          else {
            run.recorder = createLessonRecorder(run.mic, stream);
            run.recorder.start();
            run.recorderStartedAt = Date.now();
          }
        } catch (err) {
          logger.warn("Lesson recording unavailable", err instanceof Error ? err.name : "unknown");
        }
        try {
          run.meter?.close();
          run.meter = createLevelMeter(stream);
        } catch (err) {
          logger.warn("Teacher level meter unavailable", err instanceof Error ? err.name : "unknown");
        }
      },
      onStudentTranscript: (entry) => {
        if (!active()) return;
        run.transcript.push(entry);
        this.replaceState((prev) => ({ ...prev, lastExchange: { ...prev.lastExchange, student: entry.text } }), run);
      },
      onTeacherTranscript: (entry) => {
        if (!active()) return;
        // Prefer the analyser's view of when she started talking; the transcript arrives later.
        const startMs = Math.min(run.teacherSpeakingSince ?? entry.startMs, entry.startMs);
        run.teacherSpeakingSince = undefined;
        run.transcript.push({ ...entry, startMs, endMs: Math.max(startMs, entry.endMs) });
        this.replaceState((prev) => ({ ...prev, lastExchange: { ...prev.lastExchange, teacher: entry.text } }), run);
      },
      onToolCall: (name, args, callId) => {
        if (!active() || !run.conn) return;
        if (name === "show_page") {
          const pageIndex = args.pageIndex;
          if (typeof pageIndex === "number" && Number.isInteger(pageIndex) && pageIndex >= 0 && pageIndex < this.lesson.pageCount) {
            this.patch({ currentPage: pageIndex }, run);
            run.conn.respondToTool(callId, { ok: true, pageIndex });
          } else {
            run.conn.respondToTool(callId, { ok: false });
          }
          return;
        }
        const { said, better } = args;
        if (typeof said === "string" && typeof better === "string" && said.trim() && better.trim()) {
          run.corrections.push({ said: said.trim(), better: better.trim(), atMs: this.now(run) });
          run.conn.respondToTool(callId, { ok: true });
        } else {
          run.conn.respondToTool(callId, { ok: false });
        }
      },
      onStudentSpeaking: (activeSpeech) => {
        if (active()) this.patch({ studentSpeaking: activeSpeech }, run);
      },
      onResponseDone: ({ spoke, noteSeq }) => {
        if (!active() || !spoke || run.wrapUpNoteSeq === undefined || run.wrapUpReplyDoneAt !== undefined) return;
        // A response created before the wrap-up note is not the goodbye.
        if (noteSeq >= run.wrapUpNoteSeq) run.wrapUpReplyDoneAt = Date.now();
      },
      onDisconnected: (reason) => {
        if (!active() || this.phase !== "live") return;
        logger.warn("Realtime connection lost", reason);
        run.conn?.close();
        run.conn = undefined;
        this.setPhase("reconnecting", run, { studentSpeaking: false });
      },
    };
  }
}

export function useSpeakingSession(lesson: SpeakingLesson): SpeakingSessionState & {
  setCurrentPage(i: number): void;
  start(): Promise<void>;
  end(): Promise<void>;
  reconnect(): Promise<void>;
  retrySave(): Promise<void>;
} {
  const [state, setState] = useState<SpeakingSessionState>(INITIAL_STATE);
  const [controller] = useState(() => new SessionController(lesson, setState));

  useEffect(() => {
    controller.setLesson(lesson);
  }, [controller, lesson]);

  useEffect(() => {
    controller.mount();
    const onPageHide = () => controller.abort();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      controller.unmount();
    };
  }, [controller]);

  return {
    ...state,
    setCurrentPage: (i) => controller.setCurrentPage(i),
    start: () => controller.start(),
    end: () => controller.end(),
    reconnect: () => controller.reconnect(),
    retrySave: () => controller.retrySave(),
  };
}
