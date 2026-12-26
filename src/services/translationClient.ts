import { translationPrompts, type TranslationAction } from "../../server/src/shared/translationPrompts";
import { API_BASE_URL } from "../constants/api";
import { generateGeminiContent } from "./geminiClient";
import { OpenAITranslationError } from "./translationErrors";
import { readTranslationModel } from "./translationPreferences";

export async function generateTranslationText(
  action: TranslationAction,
  text: string,
  signal?: AbortSignal,
  onDelta?: (delta: string) => void,
): Promise<string> {
  const model = await readTranslationModel();
  signal?.throwIfAborted();
  const stream = action === "word_details" && onDelta && typeof TextDecoderStream !== "undefined";
  if (!model) {
    const result = await generateGeminiContent(translationPrompts[action](text), { action, signal, ...(stream && { onDelta }) });
    return result.response.text();
  }

  try {
    const { apiFetch } = await import("../utils/apiUtil");
    const response = await apiFetch(`${API_BASE_URL}/api/openai/translate`, {
      method: "POST",
      includeAuthToken: true,
      includeAppCheckToken: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, text, model, ...(stream && { stream: true }) }),
      signal,
    });
    if (stream && response.ok && response.headers.get("content-type")?.includes("application/x-ndjson")) {
      return await readDictionaryStream(response, onDelta);
    }
    const result = await response.json();
    if (!response.ok || typeof result.text !== "string" || !result.text.trim()) {
      throw new OpenAITranslationError(result.detail || "無法取得 OpenAI 譯文");
    }
    return result.text;
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof OpenAITranslationError) throw error;
    throw new OpenAITranslationError("無法連線至翻譯服務，請確認已登入並稍後再試");
  }
}

async function readDictionaryStream(response: Response, onDelta: (delta: string) => void) {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let text = "";
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) throw new OpenAITranslationError("翻譯中斷，請重新查詢");
      buffer += chunk.value;
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        const message = JSON.parse(line);
        if (message.done === true && text.trim()) return text;
        if (typeof message.delta !== "string") throw new OpenAITranslationError("翻譯資料不完整");
        text += message.delta;
        onDelta(message.delta);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
