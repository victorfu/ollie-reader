import { ApiError, apiResponse, preflight, readLimited, waitWithSignal } from "../../../../lib/api";
import { verifyFirebaseToken } from "../../../../lib/firebaseAuth";
import { verifyTranslationAccess } from "../../../../lib/translationAccess";
import { openaiSpeech } from "../../../../lib/openaiSpeech";

export const maxDuration = 30;

export async function POST(request: Request): Promise<Response> {
  return apiResponse(request, async (headers) => {
    const deadline = new AbortController();
    const timer = setTimeout(() => {
      deadline.abort(new ApiError("OpenAI 語音合成逾時，請稍後再試", 504));
    }, 25_000);
    const signal = AbortSignal.any([request.signal, deadline.signal]);
    try {
      signal.throwIfAborted();
      const identity = await waitWithSignal(verifyFirebaseToken(request), signal);
      if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
        throw new ApiError("Content-Type 必須是 application/json", 415);
      }
      const bytes = await readLimited(request, 16 * 1024, signal);
      let body: unknown;
      try {
        body = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        throw new ApiError("無效的 JSON 請求內容", 400);
      }
      if (!body || typeof body !== "object" || !("text" in body) ||
          typeof body.text !== "string" || !body.text.trim()) {
        throw new ApiError("請提供朗讀文字", 400);
      }
      if (body.text.length > 1000) throw new ApiError("請將文字分成每段 1000 字以內", 413);
      const style = "style" in body ? body.style : undefined;
      if (style !== undefined && style !== "competition" && style !== "dramatic") throw new ApiError("不支援的朗讀風格", 400);
      await verifyTranslationAccess(request, identity, signal);
      const audio = style !== undefined
        ? await openaiSpeech(body.text.trim(), signal, style)
        : await openaiSpeech(body.text.trim(), signal);
      headers.set("Content-Type", "audio/wav");
      return new Response(audio, { headers });
    } catch (error) {
      if (deadline.signal.aborted) throw deadline.signal.reason;
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }, "POST");
}
export function OPTIONS(request: Request) {
  return preflight(request, "POST", ["X-Firebase-AppCheck"]);
}
