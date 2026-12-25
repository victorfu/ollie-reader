import { ApiError, apiResponse, preflight, readLimited, waitWithSignal } from "../../../../lib/api";
import { verifyFirebaseToken } from "../../../../lib/firebaseAuth";
import { verifyTranslationAccess } from "../../../../lib/translationAccess";
import { shadowingFeedback, wavSeconds } from "../../../../lib/openaiShadowing";

export const maxDuration = 30;

const MIN_SECONDS = 0.5;

async function readWav(form: FormData, name: "demo" | "recording", maxSeconds: number): Promise<Uint8Array> {
  const file = form.get(name);
  if (!(file instanceof File)) throw new ApiError("請提供示範與跟讀錄音", 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (wavSeconds(bytes, maxSeconds) < MIN_SECONDS) throw new ApiError("錄音太短，請再試一次", 400);
  return bytes;
}

export async function POST(request: Request): Promise<Response> {
  return apiResponse(request, async (headers) => {
    const deadline = new AbortController();
    const timer = setTimeout(() => {
      deadline.abort(new ApiError("教練聆聽逾時，請稍後再試", 504));
    }, 25_000);
    const signal = AbortSignal.any([request.signal, deadline.signal]);
    try {
      signal.throwIfAborted();
      const identity = await waitWithSignal(verifyFirebaseToken(request), signal);
      const contentType = request.headers.get("content-type") ?? "";
      if (contentType.split(";")[0].trim().toLowerCase() !== "multipart/form-data") {
        throw new ApiError("Content-Type 必須是 multipart/form-data", 415);
      }
      const bytes = await readLimited(request, 3_500_000, signal);
      let form: FormData;
      try {
        form = await new Response(bytes, { headers: { "Content-Type": contentType } }).formData();
      } catch {
        throw new ApiError("無效的表單請求內容", 400);
      }
      const value = form.get("text");
      const text = typeof value === "string" ? value.trim() : "";
      if (!text) throw new ApiError("請提供跟讀句子", 400);
      if (text.length > 300) throw new ApiError("跟讀句子請在 300 字以內", 413);
      const demo = await readWav(form, "demo", 45);
      const recording = await readWav(form, "recording", 31);
      await verifyTranslationAccess(request, identity, signal);
      const feedback = await shadowingFeedback({ text, demo, recording }, signal);
      return Response.json(feedback, { headers });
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
