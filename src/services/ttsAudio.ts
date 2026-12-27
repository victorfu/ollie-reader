import type { TTSEngine } from "../types/pdf";
import { API_BASE_URL, ETTS_API_BASE_URL, ETTS_PATH } from "../constants/api";
import { ttsCache } from "./ttsCache";
import { apiFetch } from "../utils/apiUtil";
import { isAbortError } from "../utils/errorUtils";

/**
 * Fetch TTS audio blob from API or cache
 */
export async function fetchTTSBlob(
  text: string,
  speechRate: number,
  engine: TTSEngine,
  signal: AbortSignal,
  userId?: string,
): Promise<Blob> {
  const openai = engine === "openai";
  // OpenAI audio is always synthesized at natural speed. Adjust it locally.
  const audioKey = openai
    ? ttsCache.getCacheKey(text.trim(), 1, engine, "gpt-realtime-2.1-mini:marin:v1")
    : ttsCache.getCacheKey(text, speechRate, "edge");

  const cacheKey = userId ? JSON.stringify([userId, audioKey]) : audioKey;
  const pendingRequest = ttsCache.getPendingRequest(cacheKey);
  if (pendingRequest) {
    try {
      const blob = await pendingRequest;
      signal?.throwIfAborted();
      return blob;
    } catch (error) {
      // A same-key request may belong to the operation that was just stopped.
      // The latest caller must retry instead of inheriting that AbortError.
      if (signal?.aborted || !isAbortError(error)) throw error;
    }
  }

  const cachedBlob = await ttsCache.get(cacheKey);
  signal?.throwIfAborted();
  if (cachedBlob) {
    return cachedBlob;
  }

  const fetchPromise = (async () => {
    const options = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify(openai ? { text: text.trim() } : { text, speed: speechRate }),
    };
    const response = openai
      ? await apiFetch(`${API_BASE_URL}/api/openai/speech`, {
          ...options, includeAuthToken: true, includeAppCheckToken: true,
        })
      : await apiFetch(`${ETTS_API_BASE_URL}${ETTS_PATH}`, options);

    if (!response.ok) {
      let message = `TTS API 錯誤: ${response.status}`;
      try {
        const body: unknown = await response.json();
        if (body && typeof body === "object" && "detail" in body &&
          typeof body.detail === "string" && body.detail.trim()) {
          message = body.detail;
        }
      } catch (error) {
        if (isAbortError(error)) throw error;
      }
      signal?.throwIfAborted();
      throw new Error(message);
    }

    const blob = await response.blob();
    signal.throwIfAborted();
    if (openai && (blob.type !== "audio/wav" || blob.size <= 44)) {
      throw new Error("OpenAI 語音格式錯誤");
    }
    await ttsCache.set(cacheKey, blob);
    signal?.throwIfAborted();
    return blob;
  })();

  ttsCache.setPendingRequest(cacheKey, fetchPromise);

  return fetchPromise;
}
