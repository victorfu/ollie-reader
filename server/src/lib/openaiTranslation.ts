import { openAIModels } from "./openaiModels";
import { ApiError, waitWithSignal } from "./api";
import { translationPrompts, type TranslationAction } from "../shared/translationPrompts";

interface ResponseMessage {
  type: string;
  content?: { type: string; text?: string }[];
}

// Only single-word entries use the lowest supported effort. Keep the existing
// classification effort for smart_lookup and provider defaults for sentences.
function dictionaryEffort(model: string, action: string) {
  if (action !== "word_details" && action !== "smart_lookup") return;
  const family = model.replace(/-\d{4}-\d{2}-\d{2}$/, "");
  if (action === "word_details") {
    if (/^gpt-5(-mini|-nano)?$/.test(family)) return "minimal";
    if (/^gpt-(5\.[125]|5\.4(-mini|-nano)?|6-luna)$/.test(family)) return "none";
  }
  if (/^gpt-(?:[5-9]|[1-9]\d+)(?:[.-]|$)/.test(model) && !/-(?:pro|chat)(?:-|$)/.test(model)) return "low";
}

export async function translateWithOpenAI(body: unknown, signal: AbortSignal): Promise<string | ReadableStream<Uint8Array>> {
  if (!body || typeof body !== "object") throw new ApiError("請提供翻譯內容", 400);
  const { action, text, model } = body as Record<string, unknown>;
  if (typeof action !== "string" || !Object.hasOwn(translationPrompts, action)) {
    throw new ApiError("不支援的翻譯操作", 400);
  }
  if (typeof text !== "string" || !text.trim()) throw new ApiError("翻譯文字不可空白", 400);
  const stream = action === "word_details" && (body as Record<string, unknown>).stream === true;
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) throw new ApiError("伺服器尚未設定 OpenAI API 金鑰", 503);

  signal.throwIfAborted();
  if (typeof model !== "string" || !(await waitWithSignal(openAIModels(), signal)).includes(model)) {
    throw new ApiError("此模型已停用，請到設定重新選擇翻譯模型", 400);
  }
  signal.throwIfAborted();

  try {
    const effort = dictionaryEffort(model, action);
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        model,
        input: translationPrompts[action as TranslationAction](text),
        max_output_tokens: model === "gpt-4o-2024-05-13" ? 4096 : 8192,
        store: false,
        ...(stream && { stream: true }),
        ...(effort && { reasoning: { effort } }),
      }),
    });
    if (response.status === 429) throw new ApiError("OpenAI 已達使用額度或請求頻率上限，請稍後再試", 429);
    if (!response.ok) throw new ApiError("OpenAI 請求失敗，請確認伺服器金鑰與模型權限", 502);
    if (stream && response.body && response.headers.get("content-type")?.includes("text/event-stream")) {
      return dictionaryStream(response.body);
    }
    const result = await response.json() as { status: string; output?: ResponseMessage[] };
    if (result.status === "completed" && Array.isArray(result.output)) {
      const answer = result.output.filter((item) => item.type === "message")
        .flatMap((item) => item.content ?? [])
        .filter((part) => part.type === "output_text")
        .map((part) => part.text).join("").trim();
      if (answer) return answer;
    }
    throw new ApiError("OpenAI 未傳回完整譯文，請縮短文字或稍後再試", 502);
  } catch (err) {
    signal.throwIfAborted();
    if (err instanceof ApiError) throw err;
    throw new ApiError("無法取得 OpenAI 回應，請稍後再試", 502);
  }
}

// Forward only answer text. A closed connection alone is never proof of success.
function dictionaryStream(body: ReadableStream<Uint8Array>) {
  let buffer = "";
  let completed = false;
  const decoder = new TextDecoder();
  return body.pipeThrough(new TransformStream<Uint8Array, string>({
    transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop()!;
      for (const event of events) {
        const data = event.split(/\r?\n/).filter(line => line.startsWith("data:"))
          .map(line => line.slice(5).trimStart()).join("\n");
        if (!data || data === "[DONE]" || completed) continue;
        const message = JSON.parse(data);
        if (message.type === "response.output_text.delta" && typeof message.delta === "string") {
          controller.enqueue(JSON.stringify({ delta: message.delta }) + "\n");
        } else if (message.type === "response.completed" && message.response?.status === "completed") {
          completed = true;
          controller.enqueue('{"done":true}\n');
        } else if (["response.failed", "response.incomplete", "error"].includes(message.type)) {
          throw new Error("Incomplete translation");
        }
      }
    },
    flush() {
      if (!completed) throw new Error("Incomplete translation");
    },
  })).pipeThrough(new TextEncoderStream());
}
