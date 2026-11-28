// Records the class (child mic + teacher audio mixed) and meters the teacher's voice level.
import { logger } from "./logger";

const AUDIO_BITS_PER_SECOND = 32_000;
const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];

export interface LessonRecorder {
  start(): void;
  /** Stops recording, closes the AudioContext, and resolves with everything recorded so far. */
  stop(): Promise<Blob>;
  /** Swap the teacher input after a reconnect; the recording continues in the same file. */
  replaceTeacher(teacher: MediaStream): void;
}

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  return MIME_CANDIDATES.find((t) => MediaRecorder.isTypeSupported(t));
}

export function createLessonRecorder(mic: MediaStream, teacher: MediaStream): LessonRecorder {
  const ctx = new AudioContext();
  void ctx.resume().catch(() => undefined);
  const destination = ctx.createMediaStreamDestination();
  ctx.createMediaStreamSource(mic).connect(destination);
  let teacherSource = ctx.createMediaStreamSource(teacher);
  teacherSource.connect(destination);

  const mimeType = pickMimeType();
  const recorder = new MediaRecorder(destination.stream, {
    ...(mimeType ? { mimeType } : {}),
    audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  let stopping: Promise<Blob> | undefined;

  const closeContext = () => {
    if (ctx.state !== "closed") void ctx.close().catch(() => undefined);
  };
  const toBlob = () => new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/webm" });

  return {
    start() {
      if (recorder.state === "inactive") recorder.start(1000);
    },
    stop() {
      if (stopping) return stopping;
      stopping = new Promise<Blob>((resolve) => {
        if (recorder.state === "inactive") {
          closeContext();
          resolve(toBlob());
          return;
        }
        recorder.onstop = () => {
          closeContext();
          resolve(toBlob());
        };
        try {
          recorder.stop();
        } catch (err) {
          logger.warn("Recorder stop failed", err instanceof Error ? err.name : "unknown");
          closeContext();
          resolve(toBlob());
        }
      });
      return stopping;
    },
    replaceTeacher(next: MediaStream) {
      if (ctx.state === "closed") return;
      teacherSource.disconnect();
      teacherSource = ctx.createMediaStreamSource(next);
      teacherSource.connect(destination);
    },
  };
}

export interface LevelMeter {
  /** Current level, 0–1. */
  level(): number;
  close(): void;
}

/** RMS level of a stream via an AnalyserNode, scaled so normal speech lands around 0.3–1. */
export function createLevelMeter(stream: MediaStream): LevelMeter {
  const ctx = new AudioContext();
  void ctx.resume().catch(() => undefined);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  return {
    level() {
      if (ctx.state === "closed") return 0;
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) sum += s * s;
      return Math.min(1, Math.sqrt(sum / samples.length) * 4);
    },
    close() {
      if (ctx.state !== "closed") void ctx.close().catch(() => undefined);
    },
  };
}
