import { ApiError, apiResponse, preflight, readLimited } from "../../../../lib/api";
import { verifyFirebaseToken } from "../../../../lib/firebaseAuth";
import { verifyTranslationAccess } from "../../../../lib/translationAccess";
import { buddyCors, buildBuddyConfig, checkBuddyLimit } from "../../../../lib/englishBuddy";
import { issueSecret, withRealtimeDeadline } from "../../../../lib/realtimeSecret";

export const maxDuration = 30;

export function POST(request: Request) {
  return apiResponse(request, (headers) => withRealtimeDeadline(request, async (signal) => {
    const identity = await verifyFirebaseToken(request, { invalidTokenStatus: 401 });
    signal.throwIfAborted();
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      throw new ApiError("Content-Type 必須是 application/json", 415);
    }
    const bytes = await readLimited(request, 128, signal);
    let body;
    try {
      body = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new ApiError("無效的 JSON 請求內容", 400);
    }
    if (body?.version !== 1 || Object.keys(body).length !== 1) {
      throw new ApiError("僅接受 English Buddy 版本 1", 400);
    }
    if (process.env.ENGLISH_BUDDY_ENABLED !== "true") throw new ApiError("English Buddy 尚未啟用", 503);
    await verifyTranslationAccess(request, identity, signal);
    signal.throwIfAborted();
    checkBuddyLimit(identity.uid);
    return Response.json(await issueSecret(buildBuddyConfig(), signal), { headers });
  }), "POST", buddyCors);
}

export function OPTIONS(request: Request) {
  return preflight(request, "POST", ["X-Firebase-AppCheck"], buddyCors);
}
