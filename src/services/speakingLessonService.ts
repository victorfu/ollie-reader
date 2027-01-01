import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
} from "../utils/firestore";
import { auth, db } from "../utils/firebaseUtil";
import { supabase, STORAGE_BUCKET } from "../utils/supabaseClient";
import { apiFetch } from "../utils/apiUtil";
import { API_BASE_URL, SPEAKING_PREPARE_PATH } from "../constants/api";
import type { TopicCard } from "../../server/src/shared/speakingLesson";
import type { PreparePayload, SpeakingLesson, SpeakingSession } from "../types/speakingLesson";

const LESSONS = "speakingLessons";
const SESSIONS = "speakingSessions";
/** Page text above this size moves to a subdocument to stay far below Firestore's 1 MB doc limit. */
const MAX_INLINE_TEXT_BYTES = 500_000;

const AUDIO_EXTENSION_BY_TYPE: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "mp4",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
};

/** Page images are WebP, or JPEG where the browser cannot encode WebP (Safari); the extension follows the type. */
export function lessonPagePath(uid: string, lessonId: string, pageIndex: number, mimeType = "image/webp"): string {
  const ext = mimeType === "image/jpeg" ? "jpg" : "webp";
  return `speaking-lessons/${uid}/materials/${lessonId}/${pageIndex}.${ext}`;
}

export function sessionAudioPath(uid: string, sessionId: string, mimeType: string): string {
  const base = mimeType.split(";", 1)[0].trim().toLowerCase();
  return `speaking-lessons/${uid}/sessions/${sessionId}.${AUDIO_EXTENSION_BY_TYPE[base] ?? "webm"}`;
}

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("請先登入 (not signed in)");
  return uid;
}

const lessonsCol = (uid: string) => collection(db, "users", uid, LESSONS);
const lessonDoc = (uid: string, id: string) => doc(db, "users", uid, LESSONS, id);
const lessonTextDoc = (uid: string, id: string) => doc(db, "users", uid, LESSONS, id, "pages", "text");
const sessionsCol = (uid: string) => collection(db, "users", uid, SESSIONS);
const sessionDoc = (uid: string, id: string) => doc(db, "users", uid, SESSIONS, id);

/** Firestore rejects undefined field values. */
function stripUndefined<T extends Record<string, unknown>>(value: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = v;
  return out as T;
}

const toDate = (v: unknown): Date | undefined =>
  v && typeof (v as Timestamp).toDate === "function" ? (v as Timestamp).toDate() : v instanceof Date ? v : undefined;

function fromLessonData(id: string, data: DocumentData, pageTexts: string[]): SpeakingLesson {
  const last = data.lastSession as { sessionId: string; endedAt: unknown; studentSpeakingSec: number } | undefined;
  return {
    id,
    classIds: data.classIds ?? [],
    classDates: data.classDates ?? [],
    latestClassDate: data.latestClassDate ?? "",
    category: data.category,
    level: data.level,
    unit: data.unit,
    titleEn: data.titleEn,
    titleZh: data.titleZh,
    sourceFileName: data.sourceFileName ?? "",
    pdfFileId: data.pdfFileId,
    pageCount: data.pageCount ?? 0,
    coverPath: data.coverPath,
    pagePaths: data.pagePaths ?? [],
    pageTexts,
    topicCard: data.topicCard,
    status: data.status,
    preparedAt: toDate(data.preparedAt),
    preparedWithModel: data.preparedWithModel,
    lastSession: last ? { ...last, endedAt: toDate(last.endedAt) ?? new Date(0) } : undefined,
    sessionCount: data.sessionCount ?? 0,
  };
}

function fromSessionData(id: string, data: DocumentData): SpeakingSession {
  return {
    id,
    lessonId: data.lessonId,
    startedAt: toDate(data.startedAt) ?? new Date(0),
    endedAt: toDate(data.endedAt) ?? new Date(0),
    durationSec: data.durationSec ?? 0,
    studentSpeakingSec: data.studentSpeakingSec ?? 0,
    studentUtteranceCount: data.studentUtteranceCount ?? 0,
    keywordsUsed: data.keywordsUsed ?? [],
    transcript: data.transcript ?? [],
    corrections: data.corrections ?? [],
    audioPath: data.audioPath,
    recordingOffsetMs: typeof data.recordingOffsetMs === "number" ? data.recordingOffsetMs : undefined,
    model: data.model ?? "",
  };
}

export async function listLessons(): Promise<SpeakingLesson[]> {
  const uid = requireUid();
  const snap = await getDocs(query(lessonsCol(uid), orderBy("latestClassDate", "desc")));
  // List view does not need page text; skip the subdocument reads.
  return snap.docs.map((d) => fromLessonData(d.id, d.data(), d.data().pageTexts ?? []));
}

export async function getLesson(lessonId: string): Promise<SpeakingLesson | null> {
  const uid = requireUid();
  const snap = await getDoc(lessonDoc(uid, lessonId));
  if (!snap.exists()) return null;
  const data = snap.data();
  let pageTexts: string[] = data.pageTexts ?? [];
  if (data.pageTextsExternal) {
    const textSnap = await getDoc(lessonTextDoc(uid, lessonId));
    pageTexts = textSnap.exists() ? (textSnap.data().pageTexts ?? []) : [];
  }
  return fromLessonData(snap.id, data, pageTexts);
}

export async function saveLesson(lesson: SpeakingLesson): Promise<void> {
  const uid = requireUid();
  const { id, pageTexts, preparedAt, lastSession, ...rest } = lesson;
  // listLessons omits externally stored text; never let such a lesson wipe it.
  if (pageTexts.length === 0) {
    const existing = await getDoc(lessonDoc(uid, id));
    if (existing.exists() && existing.data().pageTextsExternal) {
      throw new Error("拒絕覆寫：教材文字存放於子文件，請改用 getLesson 取得完整教材");
    }
  }
  const external = new Blob([JSON.stringify(pageTexts)]).size > MAX_INLINE_TEXT_BYTES;
  if (external) await setDoc(lessonTextDoc(uid, id), { pageTexts });
  await setDoc(
    lessonDoc(uid, id),
    stripUndefined({
      ...rest,
      pageTexts: external ? [] : pageTexts,
      pageTextsExternal: external,
      preparedAt: preparedAt ? Timestamp.fromDate(preparedAt) : undefined,
      lastSession: lastSession
        ? { ...lastSession, endedAt: Timestamp.fromDate(lastSession.endedAt) }
        : undefined,
    }),
  );
}

/** Status transition only; never rewrites the rest of the doc. */
export async function setLessonStatus(lessonId: string, status: SpeakingLesson["status"]): Promise<void> {
  await updateDoc(lessonDoc(requireUid(), lessonId), { status });
}

export async function linkLessonPdf(lessonId: string, pdfFileId: string): Promise<void> {
  await updateDoc(lessonDoc(requireUid(), lessonId), { pdfFileId });
}

export async function markLessonReady(
  lessonId: string,
  result: { topicCard: TopicCard; model: string; coverPath?: string },
): Promise<void> {
  await updateDoc(
    lessonDoc(requireUid(), lessonId),
    stripUndefined({
      status: "ready",
      topicCard: result.topicCard,
      preparedAt: Timestamp.fromDate(new Date()),
      preparedWithModel: result.model,
      coverPath: result.coverPath,
    }),
  );
}

export async function addClassToLesson(
  lessonId: string,
  classId: string | undefined,
  classDate: string,
): Promise<void> {
  const uid = requireUid();
  const snap = await getDoc(lessonDoc(uid, lessonId));
  if (!snap.exists()) throw new Error("找不到教材");
  const data = snap.data();
  const classIds: string[] = data.classIds ?? [];
  const classDates: string[] = data.classDates ?? [];
  const nextDates = classDates.includes(classDate) ? classDates : [...classDates, classDate];
  const nextIds = classId && !classIds.includes(classId) ? [...classIds, classId] : classIds;
  const latest = [...nextDates, data.latestClassDate ?? ""].sort().pop() ?? classDate;
  await updateDoc(lessonDoc(uid, lessonId), {
    classIds: nextIds,
    classDates: nextDates,
    latestClassDate: latest,
  });
}

async function removePaths(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(STORAGE_BUCKET).remove(paths);
  if (error && !error.message?.includes("not found")) throw new Error(error.message || "刪除檔案失敗");
}

async function upload(path: string, blob: Blob, contentType: string): Promise<string> {
  const { error } = await supabase.storage.from(STORAGE_BUCKET).upload(path, blob, { contentType, upsert: true });
  if (error) throw new Error(error.message || "上傳失敗");
  return path;
}

export async function uploadPageImage(lessonId: string, pageIndex: number, blob: Blob): Promise<string> {
  const type = blob.type === "image/jpeg" ? "image/jpeg" : "image/webp";
  return upload(lessonPagePath(requireUid(), lessonId, pageIndex, type), blob, type);
}

export async function listSessions(lessonId: string): Promise<SpeakingSession[]> {
  const uid = requireUid();
  const snap = await getDocs(query(sessionsCol(uid), where("lessonId", "==", lessonId)));
  return snap.docs
    .map((d) => fromSessionData(d.id, d.data()))
    .sort((a, b) => b.endedAt.getTime() - a.endedAt.getTime());
}

export async function getSession(sessionId: string): Promise<SpeakingSession | null> {
  const snap = await getDoc(sessionDoc(requireUid(), sessionId));
  return snap.exists() ? fromSessionData(snap.id, snap.data()) : null;
}

/** Recompute lesson.lastSession and sessionCount from the sessions that exist. */
async function refreshLessonSessionStats(uid: string, lessonId: string): Promise<void> {
  const lessonRef = lessonDoc(uid, lessonId);
  if (!(await getDoc(lessonRef)).exists()) return;
  const sessions = await listSessions(lessonId);
  const last = sessions[0];
  await updateDoc(lessonRef, {
    sessionCount: sessions.length,
    lastSession: last
      ? {
          sessionId: last.id,
          endedAt: Timestamp.fromDate(last.endedAt),
          studentSpeakingSec: last.studentSpeakingSec,
        }
      : null,
  });
}

export async function saveSession(session: SpeakingSession): Promise<void> {
  const uid = requireUid();
  const { id, startedAt, endedAt, ...rest } = session;
  await setDoc(
    sessionDoc(uid, id),
    stripUndefined({ ...rest, startedAt: Timestamp.fromDate(startedAt), endedAt: Timestamp.fromDate(endedAt) }),
  );
  await refreshLessonSessionStats(uid, session.lessonId);
}

export async function uploadSessionAudio(sessionId: string, blob: Blob): Promise<string> {
  const contentType = blob.type.split(";", 1)[0].trim() || "audio/webm";
  return upload(sessionAudioPath(requireUid(), sessionId, blob.type), blob, contentType);
}

export async function setSessionAudioPath(sessionId: string, path: string): Promise<void> {
  await updateDoc(sessionDoc(requireUid(), sessionId), { audioPath: path });
}

export async function deleteSession(sessionId: string): Promise<void> {
  const uid = requireUid();
  const session = await getSession(sessionId);
  if (!session) return;
  if (session.audioPath) await removePaths([session.audioPath]);
  await deleteDoc(sessionDoc(uid, sessionId));
  await refreshLessonSessionStats(uid, session.lessonId);
}

export async function deleteLesson(lessonId: string): Promise<void> {
  const uid = requireUid();
  const lesson = await getLesson(lessonId);
  const sessions = await listSessions(lessonId);
  const paths = [
    ...(lesson?.pagePaths ?? []),
    ...sessions.map((s) => s.audioPath).filter((p): p is string => !!p),
  ];
  await removePaths(paths);
  for (const s of sessions) await deleteDoc(sessionDoc(uid, s.id));
  await deleteDoc(lessonTextDoc(uid, lessonId)).catch(() => undefined);
  await deleteDoc(lessonDoc(uid, lessonId));
}

export async function getSignedUrl(path: string, expiresInSec: number = 3600): Promise<string> {
  const { data, error } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrl(path, expiresInSec);
  if (error || !data?.signedUrl) throw new Error(error?.message || "取得檔案 URL 失敗");
  return data.signedUrl;
}

export async function requestTopicCard(
  payload: PreparePayload,
): Promise<{ topicCard: TopicCard; model: string }> {
  const { titleZh, ...rest } = payload;
  const body = titleZh === undefined ? rest : { ...rest, titleZh };
  const response = await apiFetch(`${API_BASE_URL}${SPEAKING_PREPARE_PATH}`, {
    method: "POST",
    includeAuthToken: true,
    includeAppCheckToken: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.topicCard) {
    throw new Error(result.detail || "備課失敗，請稍後再試");
  }
  return { topicCard: result.topicCard as TopicCard, model: String(result.model ?? "") };
}
