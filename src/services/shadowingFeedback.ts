import { API_BASE_URL } from "../constants/api";
import type { ShadowingFeedback } from "../types/shadowing";
import { apiFetch } from "../utils/apiUtil";

function isFeedback(value: unknown): value is ShadowingFeedback {
  const { status, heard, praise, tips, model } = (value ?? {}) as Record<string, unknown>;
  return (status === "ok" || status === "unclear")
    && typeof heard === "string" && typeof praise === "string" && typeof model === "string"
    && Array.isArray(tips) && tips.every((tip: unknown) => {
      const { focus, advice } = (tip ?? {}) as Record<string, unknown>;
      return typeof focus === "string" && typeof advice === "string";
    });
}

export async function requestShadowingFeedback(
  text: string,
  demo: Blob,
  recording: Blob,
  signal: AbortSignal,
): Promise<ShadowingFeedback> {
  const body = new FormData();
  body.append("text", text);
  body.append("demo", demo, "demo.wav");
  body.append("recording", recording, "recording.wav");
  // No Content-Type header: the browser adds the multipart boundary.
  const response = await apiFetch(`${API_BASE_URL}/api/openai/shadowing`, {
    method: "POST",
    includeAuthToken: true,
    includeAppCheckToken: true,
    body,
    signal,
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(detail?.detail || `Shadowing API: ${response.status}`);
  }
  const feedback: unknown = await response.json().catch(() => null);
  signal.throwIfAborted();
  if (!isFeedback(feedback)) throw new Error("Invalid shadowing feedback");
  return feedback;
}
