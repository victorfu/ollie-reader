import type { SpeechStyle } from "../types/sentencePractice";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAudioRecorder } from "./useAudioRecorder";
import { useLanguage } from "./useLanguage";
import { requestShadowingFeedback } from "../services/shadowingFeedback";
import { getSentenceDemo } from "../services/speechDemo";
import type { PracticeSentence } from "../types/sentencePractice";
import { SHADOWING_MAX_CHARS, SHADOWING_MAX_SECONDS, type ShadowingFeedback } from "../types/shadowing";
import { logger } from "../utils/logger";
import { decodeTo16k, encodeWav, isSilent, SHADOWING_RATE } from "../utils/wavEncode";

const DEMO_MAX_SECONDS = 45; // the server's limit
const MIN_TAKE_MS = 500;

export type TurnPhase = "idle" | "recording" | "listening" | "done" | "failed" | "tooShort";

export interface ShadowingTurn {
  demo: { status: "loading" | "ready" | "failed"; url: string | null; retry(): void };
  phase: TurnPhase;
  recordingUrl: string | null; // her latest take, playable as soon as recording stops
  recordingSeconds: number;
  feedback: ShadowingFeedback | null;
  elapsedMs: number | null; // how long the coach took
  micError: string | null;
  canRecord: boolean;
  toggleRecording(): void;
  retryFeedback(): void; // resend the same audio
}

/** Audio as it was loaded or recorded, with the copy for the coach once converted. */
interface Clip {
  audio: Blob;
  wav?: Blob;
}

interface Take extends Clip {
  recordedMs: number;
}

interface TurnState {
  sentenceId: string | undefined;
  demoStatus: ShadowingTurn["demo"]["status"];
  demoUrl: string | null;
  phase: Exclude<TurnPhase, "recording" | "listening">;
  feedback: ShadowingFeedback | null;
  elapsedMs: number | null;
}

const newTurn = (sentenceId: string | undefined): TurnState => ({
  sentenceId, demoStatus: "loading", demoUrl: null, phase: "idle", feedback: null, elapsedMs: null,
});

async function toWav(audio: Blob, maxSeconds: number) {
  const { samples, durationMs } = await decodeTo16k(audio);
  const kept = samples.subarray(0, maxSeconds * SHADOWING_RATE);
  return { wav: encodeWav(kept, SHADOWING_RATE), empty: durationMs < MIN_TAKE_MS || isSilent(kept) };
}

/** Converted copies stay on the clips, so asking again resends the same audio. */
async function compareTake(
  text: string,
  take: Take,
  demoClip: Promise<Clip | null>,
  signal: AbortSignal,
): Promise<Partial<TurnState>> {
  if (!take.wav) {
    if (!take.audio.size) return { phase: "tooShort" };
    try {
      const { wav, empty } = await toWav(take.audio, SHADOWING_MAX_SECONDS);
      if (empty) return { phase: "tooShort" };
      take.wav = wav;
    } catch (cause) {
      // An instant start and stop can leave only a file header, which never decodes.
      if (take.recordedMs < MIN_TAKE_MS) return { phase: "tooShort" };
      throw cause;
    }
  }
  const demo = await demoClip;
  signal.throwIfAborted();
  if (!demo) return { phase: "failed" };
  demo.wav ??= (await toWav(demo.audio, DEMO_MAX_SECONDS)).wav;
  signal.throwIfAborted();
  const startedAt = performance.now();
  const feedback = await requestShadowingFeedback(text, demo.wav, take.wav, signal);
  return { phase: "done", feedback, elapsedMs: performance.now() - startedAt };
}

export function useShadowingTurn(
  userId: string,
  speechId: string,
  sentence: PracticeSentence | null,
  style: SpeechStyle = "competition",
): ShadowingTurn {
  const { t } = useLanguage();
  const {
    isRecording, isStarting, isFinalizing, isSupported, recordingTime, audioBlob, audioUrl, error,
    startRecording, stopRecording, resetRecording,
  } = useAudioRecorder();
  const sentenceId = sentence?.id;
  // Null when there is nothing to practise: no sentence yet, or one that is too long.
  const text = sentence && sentence.english.length <= SHADOWING_MAX_CHARS ? sentence.english : null;

  const [state, setState] = useState(() => newTurn(sentenceId));
  if (state.sentenceId !== sentenceId) setState(newTurn(sentenceId));
  const update = useCallback((patch: Partial<TurnState>) => {
    setState((current) => current.sentenceId === sentenceId ? { ...current, ...patch } : current);
  }, [sentenceId]);

  const demoRequest = useRef<AbortController | null>(null);
  const demoClip = useRef<Promise<Clip | null>>(Promise.resolve(null)); // null: failed or aborted
  const coachRequest = useRef<AbortController | null>(null);
  const take = useRef<Take | null>(null);
  const recordedMs = useRef(Infinity);
  const awaitingTake = useRef(false);

  const loadDemo = useCallback((): Promise<Clip | null> => {
    if (text === null) return Promise.resolve(null);
    const controller = new AbortController();
    demoRequest.current = controller;
    const { signal } = controller;
    return getSentenceDemo(userId, speechId, text, signal, style).then((audio) => {
      if (signal.aborted) return null;
      const url = URL.createObjectURL(audio);
      signal.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true });
      update({ demoStatus: "ready", demoUrl: url });
      return { audio };
    }).catch((cause) => {
      // An aborted request can reject with an ordinary error.
      if (signal.aborted) return null;
      logger.warn("Could not load sentence demo", cause);
      update({ demoStatus: "failed" });
      return null;
    });
  }, [userId, speechId, text, update, style]);

  useEffect(() => {
    demoClip.current = loadDemo();
    return () => demoRequest.current?.abort();
  }, [loadDemo]);

  const askCoach = useCallback(() => {
    if (!take.current || text === null) return;
    const controller = new AbortController();
    coachRequest.current = controller;
    const { signal } = controller;
    compareTake(text, take.current, demoClip.current, signal).then((outcome) => {
      if (!signal.aborted) update(outcome);
    }, (cause) => {
      if (signal.aborted) return;
      logger.warn("Shadowing feedback failed", cause);
      update({ phase: "failed" });
    });
  }, [text, update]);

  useEffect(() => {
    if (!isRecording) return;
    const startedAt = performance.now();
    recordedMs.current = Infinity; // unknown until it stops
    return () => { recordedMs.current = performance.now() - startedAt; };
  }, [isRecording]);

  useEffect(() => {
    // A take that lands together with a sentence change belongs to the old sentence.
    if (!audioBlob || !awaitingTake.current) return;
    awaitingTake.current = false;
    take.current = { audio: audioBlob, recordedMs: recordedMs.current };
    askCoach();
  }, [audioBlob, askCoach]);

  // Before paint, so the previous take is never offered on the next sentence.
  useLayoutEffect(() => () => {
    awaitingTake.current = false;
    take.current = null;
    coachRequest.current?.abort();
    resetRecording();
  }, [sentenceId, resetRecording]);

  useEffect(() => {
    if (isRecording && recordingTime >= SHADOWING_MAX_SECONDS) stopRecording();
  }, [isRecording, recordingTime, stopRecording]);

  // A finished take without an outcome yet is with the coach.
  const phase = isRecording ? "recording"
    : state.phase === "idle" && audioBlob ? "listening" : state.phase;
  const canRecord = text !== null && !!isSupported && !isStarting && !isFinalizing;

  return {
    demo: {
      status: state.demoStatus,
      url: state.demoUrl,
      retry() {
        // One request at a time: an overlapping one would be paid for twice.
        if (state.demoStatus !== "failed") return;
        update({ demoStatus: "loading" });
        demoClip.current = loadDemo();
      },
    },
    phase,
    recordingUrl: audioUrl,
    recordingSeconds: recordingTime,
    feedback: state.feedback,
    elapsedMs: state.elapsedMs,
    micError: !isSupported || error ? t("practice.shadow.noMic") : null,
    canRecord,
    toggleRecording() {
      if (isRecording) {
        stopRecording();
        return;
      }
      if (!canRecord) return;
      coachRequest.current?.abort();
      take.current = null;
      awaitingTake.current = true;
      update({ phase: "idle", feedback: null, elapsedMs: null });
      void startRecording();
    },
    retryFeedback() {
      if (phase !== "failed") return;
      update({ phase: "idle" });
      askCoach();
    },
  };
}
