import { ApiError, waitWithSignal } from "./api";

export async function withRealtimeDeadline<T>(request: Request, work: (signal: AbortSignal) => Promise<T>) {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(new ApiError("建立語音連線逾時，請稍後再試", 504)), 25_000);
  const signal = AbortSignal.any([request.signal, deadline.signal]);
  try {
    signal.throwIfAborted();
    return await waitWithSignal(work(signal), signal);
  } finally {
    clearTimeout(timer);
  }
}

export async function issueSecret(session: Record<string, unknown>, signal: AbortSignal) {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) throw new ApiError("伺服器尚未設定 OpenAI API 金鑰", 503);
  signal.throwIfAborted();
  try {
    const response = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
      method: "POST", cache: "no-store", redirect: "error",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({ expires_after: { anchor: "created_at", seconds: 60 }, session }),
    });
    if (response.status === 429) throw new ApiError("OpenAI 已達使用額度或請求頻率上限，請稍後再試", 429);
    if (!response.ok) throw new ApiError("OpenAI 請求失敗，請確認伺服器金鑰與模型權限", 502);
    const result = await response.json() as { value?: unknown; expires_at?: unknown };
    if (typeof result.value !== "string" || !/^ek_\S+$/.test(result.value) ||
        typeof result.expires_at !== "number" || !Number.isSafeInteger(result.expires_at) || result.expires_at * 1000 <= Date.now()) {
      throw new ApiError("OpenAI 未傳回連線金鑰，請稍後再試", 502);
    }
    signal.throwIfAborted();
    return {
      clientSecret: result.value,
      expiresAt: result.expires_at,
      model: session.model as string,
    };
  } catch (err) {
    signal.throwIfAborted();
    if (err instanceof ApiError) throw err;
    throw new ApiError("無法取得 OpenAI 回應，請稍後再試", 502);
  }
}
