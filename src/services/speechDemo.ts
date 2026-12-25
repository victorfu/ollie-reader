import { API_BASE_URL } from "../constants/api";
import { apiFetch } from "../utils/apiUtil";
import { getFullSpeechText } from "./sentencePracticeService";
import { DEMO_PROFILE, demoPath, readDemo, saveDemo } from "./speechDemoStorage";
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

async function synthesize(userId: string, text: string, signal: AbortSignal, force: boolean) {
  const key = ttsCache.getCacheKey(text, 1, "openai", `${DEMO_PROFILE}:${userId}`);
  const cached = force ? null : await ttsCache.get(key);
  signal.throwIfAborted();
  if (cached) return cached;
  const response = await apiFetch(`${API_BASE_URL}/api/openai/speech`, {
    method: "POST",
    includeAuthToken: true,
    includeAppCheckToken: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, style: "competition" }),
    signal,
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(detail?.detail || `Speech API: ${response.status}`);
  }
  const wav = await response.blob();
  signal.throwIfAborted();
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
  source: "cloud" | "saved" | "unsaved";
  retryUpload?: () => Promise<void>;
}

export async function createSpeechDemo(
  userId: string,
  speechId: string,
  signal: AbortSignal,
  progress: (done: number, total: number) => void,
  force = false,
  uploading?: () => void,
): Promise<DemoResult> {
  signal.throwIfAborted();
  const text = await getFullSpeechText(userId, speechId);
  signal.throwIfAborted();
  const excerpts = speechExcerpts(text);
  if (!excerpts.length) throw new Error("Empty speech");
  const path = await demoPath(userId, speechId, text);
  signal.throwIfAborted();
  if (!force) {
    const audio = await readDemo(path, signal);
    signal.throwIfAborted();
    if (audio) return { text, audio, source: "cloud" };
  }
  const parts: Blob[] = [];
  progress(0, excerpts.length);
  for (const excerpt of excerpts) {
    signal.throwIfAborted();
    parts.push(await synthesize(userId, excerpt, signal, force));
    signal.throwIfAborted();
    progress(parts.length, excerpts.length);
  }
  signal.throwIfAborted();
  const audio = await encodeMp3(parts, signal);
  signal.throwIfAborted();
  uploading?.();
  const upload = () => saveDemo(path, audio, force);
  try {
    await upload();
    return { text, audio, source: "saved" };
  } catch (error) {
    signal.throwIfAborted();
    logger.warn("Could not save speech demo", error);
    return { text, audio, source: "unsaved", retryUpload: upload };
  }
}

export async function getSentenceDemo(
  userId: string,
  speechId: string,
  text: string,
  signal: AbortSignal,
): Promise<Blob> {
  signal.throwIfAborted();
  if (text.length > SHADOWING_MAX_CHARS) throw new Error("Sentence is too long");
  const path = await demoPath(userId, speechId, text);
  signal.throwIfAborted();
  const stored = await readDemo(path, signal);
  signal.throwIfAborted();
  if (stored) return stored;
  const wav = await synthesize(userId, text, signal, false);
  signal.throwIfAborted();
  const audio = await encodeMp3([wav], signal);
  signal.throwIfAborted();
  try {
    await saveDemo(path, audio, false);
  } catch (error) {
    signal.throwIfAborted();
    logger.warn("Could not save sentence demo", error);
  }
  return audio;
}
