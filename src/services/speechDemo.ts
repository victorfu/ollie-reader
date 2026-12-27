import type { SpeechStyle } from "../types/sentencePractice";
import { API_BASE_URL } from "../constants/api";
import { apiFetch } from "../utils/apiUtil";
import { getFullSpeechText, getAllSpeechSentences } from "./sentencePracticeService";
import { DEMO_PROFILE, demoPath, hasDemo, readDemo, saveDemo } from "./speechDemoStorage";
import { cacheDemo, localDemo, withDemoLock, type DemoKind } from "./speechDemoCache";
import { logger } from "../utils/logger";
import { ttsCache } from "./ttsCache";
import { SHADOWING_MAX_CHARS } from "../types/shadowing";

// Leave headroom for expressive pauses under the server's WAV and time limits.
const MAX_CHARS = 300;
const MAX_WORDS = 48;

export function speechExcerpts(text: string): string[] {
  const excerpts: string[] = [];
  let current = "";
  let words = 0;
  const flush = () => {
    if (current) excerpts.push(current);
    current = "";
    words = 0;
  };
  for (const sentence of text.split(/\r?\n/)) {
    const tokens = sentence.match(/\S+/gu);
    if (!tokens) continue;
    if (words + tokens.length > MAX_WORDS || current.length + sentence.length + 1 > MAX_CHARS) {
      flush();
    }
    for (const token of tokens) {
      if (words === MAX_WORDS || current.length + token.length + 1 > MAX_CHARS) flush();
      if (token.length > MAX_CHARS) {
        // Keep surrogate pairs intact in a long URL or text without spaces.
        for (const char of token) {
          if (current.length + char.length > MAX_CHARS) flush();
          current += char;
        }
      } else {
        current += (current ? " " : "") + token;
      }
      words++;
    }
  }
  flush();
  return excerpts;
}

function wavKey(userId: string, text: string, style: SpeechStyle) {
  return ttsCache.getCacheKey(text, 1, "openai", `${DEMO_PROFILE[style]}:${userId}`);
}

async function synthesize(
  userId: string, text: string, signal: AbortSignal, force: boolean, style: SpeechStyle,
  onGenerate?: () => void,
) {
  const key = wavKey(userId, text, style);
  const cached = force ? null : await ttsCache.get(key);
  signal.throwIfAborted();
  if (cached) return cached;
  onGenerate?.();
  signal.throwIfAborted();
  // A request already dispatched may be billed even if playback is cancelled.
  // Finish just this part under the lock and cache it for an immediate retry.
  const response = await apiFetch(`${API_BASE_URL}/api/openai/speech`, {
    method: "POST",
    includeAuthToken: true,
    includeAppCheckToken: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(style === "natural" ? { text } : { text, style }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(detail?.detail || `Speech API: ${response.status}`);
  }
  const wav = await response.blob();
  // The server produces a fixed 44-byte header, followed by mono PCM16.
  const header = new DataView(await wav.slice(0, 44).arrayBuffer());
  if (wav.type !== "audio/wav" || wav.size <= 44 || wav.size % 2 ||
      header.getUint32(0) !== 0x52494646 || header.getUint32(8) !== 0x57415645 ||
      header.getUint16(20, true) !== 1 || header.getUint16(22, true) !== 1 ||
      header.getUint32(24, true) !== 24000 || header.getUint16(34, true) !== 16 ||
      header.getUint32(40, true) !== wav.size - 44) {
    throw new Error("Invalid speech audio");
  }
  await ttsCache.set(key, wav);
  signal.throwIfAborted();
  return wav;
}

async function encodeMp3(parts: Blob[], signal: AbortSignal) {
  const worker = new Worker(new URL("../workers/speechMp3.worker.ts", import.meta.url), { type: "module" });
  try {
    return await new Promise<Blob>((resolve, reject) => {
      const fail = () => reject(new Error("MP3 encoding failed"));
      worker.onerror = fail;
      worker.onmessageerror = fail;
      worker.onmessage = ({ data }) => data?.size ? resolve(data) : fail();
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      worker.postMessage(parts);
    });
  } finally {
    worker.terminate();
  }
}

export interface DemoResult {
  text: string;
  audio: Blob;
  source: "local" | "cloud" | "saved" | "unsaved";
  retryUpload?: () => Promise<void>;
}

export type DemoStage = "loading" | "downloading" | "assembling" | "generating" | "encoding";

export async function hasSpeechDemo(
  userId: string, speechId: string, style: SpeechStyle, signal: AbortSignal, loadedText?: string,
) {
  const text = loadedText ?? await getFullSpeechText(userId, speechId);
  signal.throwIfAborted();
  const path = await demoPath(userId, speechId, text, style);
  const local = await localDemo(path);
  signal.throwIfAborted();
  return !!local || hasDemo(path, signal);
}

type Progress = (done: number, total: number, stage: DemoStage) => void;

interface DemoContext {
  userId: string;
  speechId: string;
  style: SpeechStyle;
  signal: AbortSignal;
}

interface Asset {
  path: string;
  kind: DemoKind;
}

async function upload(asset: Asset, audio: Blob, replace: boolean) {
  await saveDemo(asset.path, audio, replace);
  await cacheDemo(asset.path, { audio }, asset.kind);
}

function unsaved(asset: Asset, audio: Blob, replace: boolean, signal: AbortSignal) {
  return {
    audio, source: "unsaved" as const,
    retryUpload: () => withDemoLock(asset.path, signal, async () => {
      const latest = await localDemo(asset.path);
      signal.throwIfAborted();
      if (latest && !latest.pending) return;
      await upload(asset, latest?.audio ?? audio, latest ? latest.pending === "replace" : replace);
    }),
  };
}

async function persist(asset: Asset, audio: Blob, force: boolean, signal: AbortSignal) {
  await cacheDemo(asset.path, { audio, pending: force ? "replace" : "create" }, asset.kind);
  signal.throwIfAborted();
  try {
    await upload(asset, audio, force);
    return { audio, source: "saved" as const };
  } catch (error) {
    signal.throwIfAborted();
    logger.warn("Could not save speech demo", error);
    return unsaved(asset, audio, force, signal);
  }
}

// All three entry points check and publish the same object under the same lock.
async function resolveMp3(
  asset: Asset, signal: AbortSignal, force: boolean,
  build: () => Promise<Blob>, onDownload?: () => void, uploading?: () => void,
): Promise<Omit<DemoResult, "text">> {
  return withDemoLock(asset.path, signal, async () => {
    signal.throwIfAborted();
    if (!force) {
      const local = await localDemo(asset.path);
      signal.throwIfAborted();
      if (local) return local.pending
        ? unsaved(asset, local.audio, local.pending === "replace", signal)
        : { audio: local.audio, source: "local" as const };
      const stored = await readDemo(asset.path, signal, onDownload);
      signal.throwIfAborted();
      if (stored) {
        await cacheDemo(asset.path, { audio: stored }, asset.kind);
        return { audio: stored, source: "cloud" as const };
      }
    }
    const audio = await build();
    signal.throwIfAborted();
    uploading?.();
    return persist(asset, audio, force, signal);
  });
}

async function encodeLine(ctx: DemoContext, text: string, force: boolean, onGenerate?: () => void) {
  const parts: Blob[] = [];
  for (const excerpt of speechExcerpts(text)) {
    ctx.signal.throwIfAborted();
    parts.push(await synthesize(ctx.userId, excerpt, ctx.signal, force, ctx.style, onGenerate));
  }
  ctx.signal.throwIfAborted();
  if (!parts.length) throw new Error("Empty sentence");
  return encodeMp3(parts, ctx.signal);
}

async function sentenceClip(ctx: DemoContext, text: string, onGenerate?: () => void, onDownload?: () => void) {
  const path = await demoPath(ctx.userId, ctx.speechId, text, ctx.style);
  return resolveMp3({ path, kind: "clip" }, ctx.signal, false, () => encodeLine(ctx, text, false, onGenerate), onDownload);
}

export async function createSpeechDemo(
  userId: string,
  speechId: string,
  signal: AbortSignal,
  progress: Progress,
  force = false,
  uploading?: () => void,
  style: SpeechStyle = "competition",
): Promise<DemoResult> {
  signal.throwIfAborted();
  const sentences = await getAllSpeechSentences(userId, speechId);
  signal.throwIfAborted();
  // Preserve the original full MP3 key, but respect the actual record boundaries.
  const script = sentences.map(sentence => sentence.english);
  const text = script.join("\n");
  const lines = script.filter(line => line.trim());
  if (!lines.length) throw new Error("Empty speech");
  const path = await demoPath(userId, speechId, text, style);
  const ctx = { userId, speechId, signal, style };
  const result = await resolveMp3({ path, kind: "script" }, signal, force, async () => {
    // Earlier versions sometimes cached several lines as one WAV. Reuse a
    // complete set if the corresponding MP3 was never uploaded.
    if (!force && lines.length > 1) {
      const legacy = speechExcerpts(text);
      if (legacy.length < lines.length) {
        const parts: Blob[] = [];
        for (const excerpt of legacy) {
          const cached = await ttsCache.get(wavKey(userId, excerpt, style));
          signal.throwIfAborted();
          if (!cached) break;
          parts.push(cached);
        }
        if (parts.length === legacy.length) {
          progress(parts.length, parts.length, "encoding");
          return encodeMp3(parts, signal);
        }
      }
    }
    const clips = new Map<string, Blob>();
    for (const [index, line] of lines.entries()) {
      progress(index, lines.length, "assembling");
      signal.throwIfAborted();
      if (clips.has(line)) continue;
      const generating = () => progress(index, lines.length, "generating");
      // A single-line script is already locked by resolveMp3.
      const clip = force || line === text
        ? await encodeLine(ctx, line, force, generating)
        : (await sentenceClip(ctx, line, generating, () => progress(index, lines.length, "downloading"))).audio;
      clips.set(line, clip);
    }
    signal.throwIfAborted();
    progress(lines.length, lines.length, "encoding");
    // The worker emits independent, tagless, constant-rate 24 kHz mono MP3
    // frame streams. Joining them keeps the exact sentence audio without transcoding.
    const audio = lines.length === 1 ? clips.get(lines[0])!
      : new Blob(lines.map(line => clips.get(line)!), { type: "audio/mpeg" });
    if (force) {
      // A failed synthesis must not replace any previous sentence recording.
      for (const [line, clip] of clips) {
        if (line === text) continue;
        const linePath = await demoPath(userId, speechId, line, style);
        await withDemoLock(linePath, signal, () => persist({ path: linePath, kind: "clip" }, clip, true, signal));
      }
    }
    return audio;
  }, () => progress(0, 0, "downloading"), uploading);
  return { text, ...result };
}

export async function getSentenceDemo(
  userId: string,
  speechId: string,
  text: string,
  signal: AbortSignal,
  style: SpeechStyle = "competition",
): Promise<Blob> {
  signal.throwIfAborted();
  if (text.length > SHADOWING_MAX_CHARS) throw new Error("Sentence is too long");
  return getPracticeAudio(userId, speechId, text, signal, style);
}

// Regular practice can contain longer lines than the recording exercise allows.
export async function getPracticeAudio(
  userId: string, speechId: string, text: string, signal: AbortSignal, style: SpeechStyle,
  onGenerate?: () => void,
): Promise<Blob> {
  signal.throwIfAborted();
  const result = await sentenceClip({ userId, speechId, signal, style }, text, onGenerate);
  signal.throwIfAborted();
  return result.audio;
}
