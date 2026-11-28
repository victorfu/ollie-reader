// In-memory holder for class recordings whose upload failed. Lost on reload, by design:
// we never persist a child's voice locally.
import { setSessionAudioPath, uploadSessionAudio } from "./speakingLessonService";

const pending = new Map<string, Blob>();

export function setPendingAudio(sessionId: string, blob: Blob): void {
  pending.set(sessionId, blob);
}

export function getPendingAudio(sessionId: string): Blob | undefined {
  return pending.get(sessionId);
}

export async function retryPendingAudio(sessionId: string): Promise<string> {
  const blob = pending.get(sessionId);
  if (!blob) throw new Error("找不到待上傳的錄音（可能已重新整理頁面）");
  const path = await uploadSessionAudio(sessionId, blob);
  await setSessionAudioPath(sessionId, path);
  pending.delete(sessionId);
  return path;
}
