# Speaking Lessons (AI Teacher) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upload an OIKID material PDF → auto-prepare a topic card → hold a ~25-minute voice conversation with an AI teacher (`gpt-realtime-2.1`) → save transcript, recording and results; lessons are repeatable.

**Architecture:** The browser renders PDF pages (pdf.js via `react-pdf`), uploads page images to Supabase under the signed-in uid, and calls `POST /api/speaking/prepare` (server, OpenAI Responses API with JSON schema) for the topic card, then writes the lesson to Firestore. For class, the browser asks `POST /api/openai/realtime-session` for an ephemeral client secret (session pre-configured with teacher instructions + `show_page` / `mark_recast` tools) and connects to OpenAI over WebRTC directly. The app owns pacing (segment timer, 25-min wrap-up, 30-min hard cap), records mic+teacher audio, and saves the session.

**Tech Stack:** React 19, React Router 7, TypeScript strict, Tailwind v4 + DaisyUI, lucide-react, Vitest + jsdom (web) / Vitest (server); Next.js route handlers on Vercel; Firestore (`users/{uid}/...`); Supabase Storage bucket `ollie-reader`; OpenAI Realtime (WebRTC) + Responses API.

**Spec:** `docs/superpowers/specs/2026-11-28-speaking-lessons-design.md`

## Global Constraints

- All data belongs to the signed-in Firebase uid. Firestore: `users/{uid}/speakingLessons/{lessonId}`, `users/{uid}/speakingSessions/{sessionId}`. Supabase: `speaking-lessons/{uid}/materials/{lessonId}/{pageIndex}.webp`, `speaking-lessons/{uid}/sessions/{sessionId}.{webm|mp4}`. Store **paths**, play via signed URLs.
- Do not change Firestore rules, indexes, or deploy anything to Firebase; if a task seems to need it, stop and ask Victor. (The Supabase policy already allows `speaking-lessons`.)
- Server routes copy the translate route's guard order: `verifyFirebaseToken` → content-type/size checks → `verifyTranslationAccess` → OpenAI. Never log keys, material text, transcripts, or audio.
- `OPENAI_API_KEY` stays server-side. Model names are env-configurable: `OPENAI_REALTIME_MODEL` (default `gpt-realtime-2.1`), `OPENAI_REALTIME_TRANSCRIBE_MODEL`, `OPENAI_REALTIME_VOICE`, `OPENAI_SPEAKING_PREP_MODEL`.
- Vercel request body ≤ 4.5 MB: the prepare payload must be capped at 4,000,000 bytes.
- Pacing: segments ≈ 3 / 10 / 9 / 3 minutes (warmup, picture-talk, personal, wrapup); wrap-up notice at 25:00; **hard disconnect at 30:00 wall-clock**, even with the tab hidden.
- Recording: mic + teacher mixed mono, ~24–32 kbps, `audio/webm;codecs=opus` else `audio/mp4`; must stay under the existing 10 MB audio cap.
- UI follows `CLAUDE.md` macOS-HIG tokens; routes via `lazyWithReload`; strings via i18n (`src/i18n/zh-TW.ts` + `en.ts`); logging via `logger`; motion respects `prefers-reduced-motion`; touch targets ≥ 44px.
- Kid-facing copy never shows scores or an error list.

## Review Focus

1. **Mic permission denied / no input device** → a clear "how to enable the mic" message on the pre-class card, and **no** client secret is requested (no spend). Test in Task 9.
2. **Speakers instead of headphones** → teacher audio must not interrupt itself: `getUserMedia` uses `echoCancellation/noiseSuppression/autoGainControl: true`, session uses `semantic_vad` with `eagerness: "low"`. Tests in Tasks 4 and 7.
3. **Every way a lesson ends closes the connection** (End button, 30-min cap, route unmount, tab close) → `RTCPeerConnection.close()` and mic tracks stopped. Test in Task 7.
4. **Recording upload fails after class** → the session doc (transcript + stats) is still saved and the results page offers retry. Test in Task 7.
5. **Large PDFs** (20+ pages, big images) → prepare payload shrinks to ≤ 4,000,000 bytes instead of a 413. Test in Task 6.

---

### Task 1: Verify OpenAI model names and Realtime API shape

**Files:**
- Modify: `docs/superpowers/specs/2026-11-28-speaking-lessons-design.md` (record findings under 前置確認 1)

**Interfaces:**
- Produces: confirmed values for the four env vars in Global Constraints, and the confirmed endpoints/event names used in Tasks 4 and 7 (expected: `POST https://api.openai.com/v1/realtime/client_secrets`, `POST https://api.openai.com/v1/realtime/calls` with `application/sdp`, data channel `oai-events`).

- [ ] **Step 1: Get a usable key.** `server/.env.local` has no `OPENAI_API_KEY`. Ask Victor to run `! cd server && vercel env pull .env.local` (or paste the key into `server/.env.local`). Do not print the key.
- [ ] **Step 2: List models.** Run: `cd server && set -a && . ./.env.local && set +a && curl -s https://api.openai.com/v1/models -H "Authorization: Bearer $OPENAI_API_KEY" | python3 -c "import sys,json;print('\n'.join(sorted(m['id'] for m in json.load(sys.stdin)['data'] if any(k in m['id'] for k in ('realtime','transcribe','gpt-5','gpt-6','gpt-7')))))"`. Expected: a list containing the realtime model. If `gpt-realtime-2.1` is absent, pick the newest `gpt-realtime*` and tell Victor.
- [ ] **Step 3: Check the current Realtime docs** (platform.openai.com Realtime WebRTC guide + client secrets reference) and confirm the endpoints, `session` fields (`type`, `model`, `instructions`, `audio.input.transcription`, `audio.input.turn_detection`, `audio.output.voice`, `tools`) and event names listed in Task 7. Note any differences.
- [ ] **Step 4: Record findings** in the spec (model ids, transcribe model, voice, prep model, any API-shape differences) and commit: `git commit -am "docs: record verified OpenAI realtime models"`.

---

### Task 2: Shared lesson types and topic-card schema

**Files:**
- Create: `server/src/shared/speakingLesson.ts`
- Test: `server/src/shared/speakingLesson.test.ts`

(Shared like `server/src/shared/translationPrompts.ts`, which the web app already imports.)

**Interfaces:**
- Produces:
  ```ts
  export type LessonCategory = "regular" | "story" | "conversation" | "phonics" | "other";
  export type LessonPhase = "warmup" | "picture-talk" | "personal" | "wrapup";
  export interface TopicQuestion { text: string; hint?: string; followUp?: string }
  export interface TopicSegment { phase: LessonPhase; minutes: number; pageIndexes: number[]; questions: TopicQuestion[] }
  export interface TopicPage { pageIndex: number; skip: boolean; visualDescription: string }
  export interface TopicKeyword { word: string; meaningZh: string; pageIndex?: number }
  export interface TopicCard { summary: string; pages: TopicPage[]; keywords: TopicKeyword[]; segments: TopicSegment[] }
  export const LESSON_PHASES: readonly LessonPhase[]; // in order
  export const topicCardJsonSchema: Record<string, unknown>; // strict JSON schema for OpenAI structured output
  export function parseTopicCard(value: unknown, pageCount: number): TopicCard; // throws Error on invalid
  ```

- [ ] **Step 1: Write failing tests** in `speakingLesson.test.ts`:
  - `parseTopicCard accepts a valid card` → returns equal object.
  - `rejects segments not exactly the 4 phases in order` → throws.
  - `rejects keywords count outside 5–8` → throws.
  - `rejects pageIndex >= pageCount in pages, segments, keywords` → throws.
  - `rejects a segment with zero questions` → throws.
  - `topicCardJsonSchema requires summary, pages, keywords, segments and sets additionalProperties false` → assertion on the object.
- [ ] **Step 2: Run** `cd server && npx vitest run src/shared/speakingLesson.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement** types, `LESSON_PHASES = ["warmup","picture-talk","personal","wrapup"]`, the schema, and `parseTopicCard` (hand-written checks; no new dependency).
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(speaking): add shared topic card types and schema"`.

---

### Task 3: Material filename parsing

**Files:**
- Create: `src/utils/oikidMaterialName.ts`
- Test: `src/utils/oikidMaterialName.test.ts`

**Interfaces:**
- Consumes: `LessonCategory` (Task 2).
- Produces:
  ```ts
  export interface ParsedMaterial {
    lessonId: string; classId?: string; classDate: string /* ISO "YYYY-MM-DDTHH:mm" */;
    category: LessonCategory; level?: number; unit?: number; titleEn: string; titleZh?: string;
  }
  export function parseMaterialFileName(fileName: string, now: Date): ParsedMaterial;
  ```

- [ ] **Step 1: Write failing tests** using real filenames:
  - `"20261121_1830_7411789_Lv5 NCL A5 Unit 3.pdf"` → `{ lessonId: "lv5-ncl-a5-unit-3", classId: "7411789", classDate: "2026-11-21T18:30", category: "regular", level: 5, unit: 3, titleEn: "Lv5 NCL A5 Unit 3" }`.
  - `"20261127_2000_7430724_[FW 歷史人文] Cindy Gets A New Pet - Cindy得到新寵物.pdf"` → `category: "story"`, `titleEn: "Cindy Gets A New Pet"`, `titleZh: "Cindy得到新寵物"`, `lessonId: "cindy-gets-a-new-pet"`.
  - `[FW 寓言童話]`, `[FW 自然科學]`, `[FW 旅遊生活]` → `"story"`; `[FW 會話討論] Conversation Corner Let's Debate 1 - ...` → `"conversation"`, lessonId `"conversation-corner-lets-debate-1"`; `[FW 發音] (21) Phonics Corner Phoneme n p r - ...` → `"phonics"`.
  - Same material on two dates (`20250308_..._[FW 旅遊生活] Clothes, seasons and places - 衣服、季節和地點.pdf` and the `20261113` one) → identical `lessonId`.
  - Non-OIKID name `"my notes.pdf"` → `category: "other"`, `titleEn: "my notes"`, `classId: undefined`, `classDate` from `now`, lessonId `"my-notes"`.
  - A title with only CJK characters → lessonId is non-empty and stable (fallback: `"m-" + short hash of the title`).
- [ ] **Step 2: Run** `npx vitest run src/utils/oikidMaterialName.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Regex `^(\d{8})_(\d{4})_(\d+)_(.+)\.pdf$`; strip the `[FW xxx]` tag and the leading `(NN)`; split `" - "` into English/Chinese; slug = lowercase ASCII words joined by `-`, drop apostrophes.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(speaking): parse OIKID material filenames"`.

---

### Task 4: Server — `POST /api/speaking/prepare`

**Files:**
- Create: `server/src/lib/speakingPrepare.ts`, `server/src/app/api/speaking/prepare/route.ts`
- Test: `server/src/app/api/speaking/prepare/route.test.ts`

**Interfaces:**
- Consumes: `topicCardJsonSchema`, `parseTopicCard`, `TopicCard` (Task 2); `apiResponse`, `preflight`, `readLimited`, `ApiError` (`server/src/lib/api.ts`); `verifyFirebaseToken`, `verifyTranslationAccess`.
- Produces: request body `{ titleEn: string; titleZh?: string; category: LessonCategory; pages: { pageIndex: number; text: string; imageDataUrl?: string }[] }` (≤ 4,000,000 bytes, ≤ 40 pages, images `data:image/webp|jpeg;base64,...`); response `{ topicCard: TopicCard, model: string }`. Lib: `export async function prepareTopicCard(body: unknown, signal: AbortSignal): Promise<{ topicCard: TopicCard; model: string }>`.

- [ ] **Step 1: Write failing route tests** mirroring `server/src/app/api/openai/translate/route.test.ts` (mock `verifyFirebaseToken`, `verifyTranslationAccess`, stub `fetch`):
  - `checks sign-in before contacting OpenAI` → 401, fetch not called.
  - `rejects users outside the allow-list` → 403, fetch not called.
  - `rejects bodies over 4,000,000 bytes` → 413; `rejects zero pages or > 40 pages` → 400; `rejects non-image data URLs` → 400; missing key → 503.
  - `sends text + images to the Responses API with the strict JSON schema and returns the parsed card` → fetch called with `https://api.openai.com/v1/responses`, body has `model` = `OPENAI_SPEAKING_PREP_MODEL`, `text.format.type === "json_schema"`, `store: false`, input contains `input_image` parts; response `{ topicCard, model }`.
  - `returns 502 when OpenAI output fails parseTopicCard`; `maps OpenAI 429 to 429`.
  - OPTIONS preflight allows `X-Firebase-AppCheck`.
- [ ] **Step 2: Run** `cd server && npx vitest run src/app/api/speaking/prepare` → FAIL.
- [ ] **Step 3: Implement** `prepareTopicCard` + route (`maxDuration = 120`, 110 s deadline like translate). The prompt (in the lib) tells the model: audience is a Chinese-speaking child around CEFR A2; goal is getting her to talk, not quizzing; mark OIKID "Rules"/上課規則 and pure title pages `skip: true`; write a concrete `visualDescription` for every page; 5–8 keywords with zh meanings; 4 segments in order with minutes 3/10/9/3; open-ended questions only, each with `hint` (sentence starter) and `followUp`; for conversation/phonics materials, picture-talk becomes role-play / target-sound word games.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(speaking): add topic card prepare API"`.

---

### Task 5: Server — `POST /api/openai/realtime-session`

**Files:**
- Create: `server/src/lib/realtimeSession.ts`, `server/src/app/api/openai/realtime-session/route.ts`
- Test: `server/src/lib/realtimeSession.test.ts`, `server/src/app/api/openai/realtime-session/route.test.ts`

**Interfaces:**
- Consumes: Task 2 types/`parseTopicCard`; same guards as Task 4.
- Produces: request `{ titleEn: string; topicCard: TopicCard; pageCount: number }` (≤ 256 KB); response `{ clientSecret: string; expiresAt: number; model: string }`. Lib:
  ```ts
  export function buildTeacherInstructions(titleEn: string, card: TopicCard): string;
  export function buildRealtimeSessionConfig(titleEn: string, card: TopicCard): Record<string, unknown>;
  export async function createRealtimeClientSecret(body: unknown, signal: AbortSignal): Promise<{ clientSecret: string; expiresAt: number; model: string }>;
  ```
  Tool definitions in the session: `show_page({ pageIndex: integer })`, `mark_recast({ said: string, better: string })`.

- [ ] **Step 1: Write failing lib tests:**
  - `instructions include every rule from spec §3`: assert substrings for short turns + open questions, scaffolding with the hints, follow-ups for short answers, recast-not-correct, Chinese → help say it in English, "call show_page when moving to a page", "call mark_recast whenever you model a better sentence", and that only non-skipped pages' `visualDescription`s appear.
  - `session config` → `type: "realtime"`, `model` from `OPENAI_REALTIME_MODEL` (default `"gpt-realtime-2.1"`), `audio.input.turn_detection` = `{ type: "semantic_vad", eagerness: "low" }`, `audio.input.transcription.model` from env, `audio.output.voice` from env, tools named `show_page` and `mark_recast`.
- [ ] **Step 2: Write failing route tests:** 401/403 before upstream; invalid card → 400; >256 KB → 413; missing key → 503; success posts to `https://api.openai.com/v1/realtime/client_secrets` with `{ session: ... }` and returns `{ clientSecret, expiresAt, model }`; the response never contains `OPENAI_API_KEY`.
- [ ] **Step 3: Run** `cd server && npx vitest run src/lib/realtimeSession.test.ts src/app/api/openai/realtime-session` → FAIL.
- [ ] **Step 4: Implement** (use the shapes confirmed in Task 1).
- [ ] **Step 5: Run** → PASS. Then `cd server && npm test` → all pass.
- [ ] **Step 6: Commit** `git commit -m "feat(speaking): mint ephemeral realtime sessions"`.

---

### Task 6: Frontend — lesson data service and PDF upload pipeline

**Files:**
- Create: `src/types/speakingLesson.ts`, `src/services/speakingLessonService.ts`, `src/services/speakingMaterialProcessor.ts`, `src/hooks/useLessonUpload.ts`
- Modify: `src/constants/api.ts` (add `SPEAKING_PREPARE_PATH = "/api/speaking/prepare"`, `REALTIME_SESSION_PATH = "/api/openai/realtime-session"`)
- Test: `src/services/speakingLessonService.test.ts`, `src/services/speakingMaterialProcessor.test.ts`, `src/hooks/useLessonUpload.test.tsx`

**Interfaces:**
- Consumes: Tasks 2–4; `db`, `auth` (`src/utils/firebaseUtil.ts`); Firestore helpers from `src/utils/firestore.ts`; `supabase`, `STORAGE_BUCKET`; `apiFetch` (`src/utils/apiUtil.ts`, `includeAuthToken: true, includeAppCheckToken: true`).
- Produces:
  ```ts
  // src/types/speakingLesson.ts
  export type LessonStatus = "uploading" | "preparing" | "ready" | "failed";
  export interface SpeakingLesson { id: string; classIds: string[]; classDates: string[]; latestClassDate: string;
    category: LessonCategory; level?: number; unit?: number; titleEn: string; titleZh?: string; sourceFileName: string;
    pageCount: number; coverPath?: string; pagePaths: string[]; pageTexts: string[]; topicCard?: TopicCard;
    status: LessonStatus; preparedAt?: Date; preparedWithModel?: string;
    lastSession?: { sessionId: string; endedAt: Date; studentSpeakingSec: number }; sessionCount: number }
  export interface TranscriptEntry { speaker: "student" | "teacher"; text: string; startMs: number; endMs: number }
  export interface Recast { said: string; better: string; atMs: number }
  export interface SpeakingSession { id: string; lessonId: string; startedAt: Date; endedAt: Date; durationSec: number;
    studentSpeakingSec: number; studentUtteranceCount: number; keywordsUsed: string[]; transcript: TranscriptEntry[];
    corrections: Recast[]; audioPath?: string; model: string }

  // src/services/speakingLessonService.ts
  export function lessonPagePath(uid: string, lessonId: string, pageIndex: number): string;
  export function sessionAudioPath(uid: string, sessionId: string, mimeType: string): string;
  export async function listLessons(): Promise<SpeakingLesson[]>;           // ordered by latestClassDate desc
  export async function getLesson(lessonId: string): Promise<SpeakingLesson | null>;
  export async function saveLesson(lesson: SpeakingLesson): Promise<void>;
  export async function addClassToLesson(lessonId: string, classId: string | undefined, classDate: string): Promise<void>;
  export async function uploadPageImage(lessonId: string, pageIndex: number, blob: Blob): Promise<string>; // returns path
  export async function listSessions(lessonId: string): Promise<SpeakingSession[]>;
  export async function getSession(sessionId: string): Promise<SpeakingSession | null>;
  export async function saveSession(session: SpeakingSession): Promise<void>; // also updates lesson.lastSession + sessionCount
  export async function uploadSessionAudio(sessionId: string, blob: Blob): Promise<string>;
  export async function setSessionAudioPath(sessionId: string, path: string): Promise<void>;
  export async function deleteSession(sessionId: string): Promise<void>;     // removes audio + doc, recomputes lastSession/sessionCount
  export async function deleteLesson(lessonId: string): Promise<void>;       // removes page images, all its sessions + audio, doc
  export async function getSignedUrl(path: string, expiresInSec?: number): Promise<string>;
  export async function requestTopicCard(payload: PreparePayload): Promise<{ topicCard: TopicCard; model: string }>;

  // src/services/speakingMaterialProcessor.ts
  export interface RenderedPage { pageIndex: number; text: string; image: Blob /* webp, width 1280 */ }
  export async function renderPdf(file: File, signal?: AbortSignal): Promise<RenderedPage[]>;
  export interface PreparePayload { titleEn: string; titleZh?: string; category: LessonCategory;
    pages: { pageIndex: number; text: string; imageDataUrl?: string }[] }
  export async function buildPreparePayload(meta: ParsedMaterial, pages: RenderedPage[], maxBytes?: number /* 4_000_000 */): Promise<PreparePayload>;

  // src/hooks/useLessonUpload.ts
  export interface UploadItem { fileName: string; lessonId?: string; state: "queued" | "rendering" | "uploading" | "preparing" | "done" | "failed"; error?: string }
  export function useLessonUpload(): { items: UploadItem[]; enqueue(files: File[]): void; retry(fileName: string): void; reprepare(lessonId: string): void };
  ```
  Firestore lessons live in a separate subcollection if `pageTexts` would push the doc near 1 MB: store `pageTexts` in `users/{uid}/speakingLessons/{lessonId}/pages/text` when total text > 500 KB (implementer's helper, hidden behind `getLesson`).

- [ ] **Step 1: Write failing service tests** (mock `src/utils/firestore` + `supabaseClient` as existing service tests do, e.g. `audioUploadService.test.ts`):
  - paths: `lessonPagePath("u1","lv5-ncl-a5-unit-3",0)` → `"speaking-lessons/u1/materials/lv5-ncl-a5-unit-3/0.webp"`; `sessionAudioPath("u1","s1","audio/webm;codecs=opus")` → `"speaking-lessons/u1/sessions/s1.webm"`, `"audio/mp4"` → `.mp4`.
  - `saveSession updates lesson.lastSession and increments sessionCount`.
  - `deleteLesson removes every page image, every session audio and every session doc for that lesson`.
  - `deleteSession recomputes lastSession from the remaining sessions`.
- [ ] **Step 2: Write failing processor tests:**
  - `buildPreparePayload stays under maxBytes` with 30 fake 300 KB images → JSON byte length ≤ 4,000,000; images are re-encoded smaller first, then dropped from text-only pages (pages whose text ≥ 400 chars), never exceeding the cap.
  - `buildPreparePayload keeps every page's text`.
  (`renderPdf` uses canvas; cover it with one test that mocks `pdfjs.getDocument` and asserts one `RenderedPage` per page with extracted text joined by spaces.)
- [ ] **Step 3: Write failing hook tests** (mock service + processor):
  - `processes files sequentially: rendering → uploading → preparing → done`, and `saveLesson` is called with `status: "ready"` and the returned `topicCard`.
  - `re-uploading an existing ready lesson only calls addClassToLesson` (no render, no prepare).
  - `a failed prepare marks the item failed and the lesson status "failed"; retry reuses uploaded pagePaths` (no second `uploadPageImage` calls).
  - `continues the queue after one file fails`.
- [ ] **Step 4: Run** `npx vitest run src/services/speakingLessonService.test.ts src/services/speakingMaterialProcessor.test.ts src/hooks/useLessonUpload.test.tsx` → FAIL.
- [ ] **Step 5: Implement.** `renderPdf` imports `pdfjs` from `react-pdf` and sets the worker the same way as `usePdfWorker`; render each page to an `OffscreenCanvas`/canvas at width 1280, `toBlob("image/webp", 0.8)`. `coverPath` = first page with `skip: false`.
- [ ] **Step 6: Run** → PASS.
- [ ] **Step 7: Commit** `git commit -m "feat(speaking): upload materials and prepare lessons"`.

---

### Task 7: Frontend — realtime client, pacing, recording, session hook

**Files:**
- Create: `src/utils/lessonPacing.ts`, `src/services/realtimeClient.ts`, `src/utils/lessonRecorder.ts`, `src/services/pendingSessionAudio.ts`, `src/hooks/useSpeakingSession.ts`
- Test: `src/utils/lessonPacing.test.ts`, `src/hooks/useSpeakingSession.test.tsx`

**Interfaces:**
- Consumes: Task 6 service (`saveSession`, `uploadSessionAudio`, `setSessionAudioPath`), constants; Task 2 types.
- Produces:
  ```ts
  // lessonPacing.ts
  export const WRAP_UP_AT_MS = 25 * 60_000;
  export const HARD_CAP_MS = 30 * 60_000;
  export function segmentAt(elapsedMs: number, segments: TopicSegment[]): number;          // index, clamps to last
  export function segmentStartMs(index: number, segments: TopicSegment[]): number;
  export function computeStats(transcript: TranscriptEntry[], keywords: string[]):
    { studentSpeakingSec: number; studentUtteranceCount: number; keywordsUsed: string[] };  // keywords matched case-insensitively on word boundaries, incl. simple -s/-ed/-ing forms

  // realtimeClient.ts
  export interface RealtimeHandlers {
    onTeacherAudioTrack(stream: MediaStream): void;
    onStudentTranscript(entry: TranscriptEntry): void; onTeacherTranscript(entry: TranscriptEntry): void;
    onToolCall(name: "show_page" | "mark_recast", args: Record<string, unknown>, callId: string): void;
    onStudentSpeaking(active: boolean): void; onTeacherSpeaking(active: boolean): void;
    onDisconnected(reason: "closed" | "failed"): void;
  }
  export interface RealtimeConnection { send(event: object): void; sendSystemNote(text: string): void; respondToTool(callId: string, output: object): void; close(): void }
  export async function connectRealtime(opts: { clientSecret: string; mic: MediaStream; handlers: RealtimeHandlers; startedAt: number }): Promise<RealtimeConnection>;

  // lessonRecorder.ts
  export interface LessonRecorder { start(): void; stop(): Promise<Blob> }
  export function createLessonRecorder(mic: MediaStream, teacher: MediaStream): LessonRecorder; // AudioContext mix → MediaRecorder, mimeType webm/opus else mp4, audioBitsPerSecond 32000

  // pendingSessionAudio.ts — in-memory holder for recordings whose upload failed (lost on reload, by design)
  export function setPendingAudio(sessionId: string, blob: Blob): void;
  export function getPendingAudio(sessionId: string): Blob | undefined;
  export async function retryPendingAudio(sessionId: string): Promise<string>; // uploadSessionAudio + setSessionAudioPath, clears on success

  // useSpeakingSession.ts
  export type SessionPhase = "idle" | "connecting" | "live" | "reconnecting" | "ending" | "saving" | "saved" | "error";
  export function useSpeakingSession(lesson: SpeakingLesson): {
    phase: SessionPhase; segmentIndex: number; currentPage: number; setCurrentPage(i: number): void;
    lastExchange: { teacher?: string; student?: string }; studentSpeaking: boolean; teacherLevel: number;
    start(): Promise<void>; end(): Promise<void>; reconnect(): Promise<void>; sessionId?: string; error?: string };
  ```
  Event mapping in `realtimeClient` (adjust to Task 1 findings): `conversation.item.input_audio_transcription.completed` → student transcript; `response.output_audio_transcript.done` → teacher transcript; `input_audio_buffer.speech_started/stopped` → student speaking; `output_audio_buffer.started/stopped` → teacher speaking; `response.function_call_arguments.done` → tool call. `sendSystemNote` = `conversation.item.create` (role `system`, `input_text`) + `response.create`.

- [ ] **Step 1: Write failing pacing tests:** with minutes 3/10/9/3: `segmentAt(0)=0`, `segmentAt(3*60_000)=1`, `segmentAt(13*60_000)=2`, `segmentAt(22*60_000)=3`, `segmentAt(40*60_000)=3`; `computeStats` sums only student `endMs-startMs`, counts student entries, finds `"adopted"` for keyword `"adopt"` and ignores teacher lines.
- [ ] **Step 2: Write failing hook tests** (mock `connectRealtime`, `createLessonRecorder`, `apiFetch`, `navigator.mediaDevices.getUserMedia`, service; fake timers):
  - `start requests mic with echoCancellation, noiseSuppression and autoGainControl true, then fetches a client secret` (in that order).
  - `if getUserMedia rejects, no client secret is requested and phase is "error"`.
  - `sends a system note at each segment boundary and at 25:00`.
  - `force-closes the connection at 30:00 even if document.hidden is true` (advance `Date.now` and timers).
  - `end(), unmount and pagehide each call connection.close() and stop mic tracks`.
  - `show_page tool call sets currentPage and responds to the tool; mark_recast appends a Recast`.
  - `on end: saveSession is called with transcript + computeStats output, then audio is uploaded and setSessionAudioPath called`.
  - `if audio upload fails, the session is still saved, the blob is in getPendingAudio(sessionId), and retryPendingAudio succeeds later`.
  - `onDisconnected("failed") sets phase "reconnecting"; reconnect() mints a new secret, reconnects, and sends a system note with the current segment and the last 6 transcript lines; the 30:00 cap still counts from the original start`.
- [ ] **Step 3: Run** `npx vitest run src/utils/lessonPacing.test.ts src/hooks/useSpeakingSession.test.tsx` → FAIL.
- [ ] **Step 4: Implement.** Elapsed time = `Date.now() - startedAt` checked by a 1 s interval (wall-clock, so hidden tabs still hit the cap). Session id = `crypto.randomUUID()`. After the 25:00 note, end automatically when the teacher's next response finishes or at 27:00, whichever first; the 30:00 cap is the backstop. `teacherLevel` from an `AnalyserNode` on the teacher stream (0–1).
- [ ] **Step 5: Run** → PASS.
- [ ] **Step 6: Commit** `git commit -m "feat(speaking): realtime session with pacing and recording"`.

---

### Task 8: Course list page, upload UI, route and nav

**Files:**
- Create: `src/components/SpeakingLessons/SpeakingLessonsPage.tsx`, `src/components/SpeakingLessons/LessonCard.tsx`, `src/components/SpeakingLessons/UploadQueue.tsx`, `src/hooks/useSpeakingLessons.ts`
- Modify: `src/App.tsx` (lazy imports, `navItems` entry `{ to: "/speaking", labelKey: "nav.speaking", icon: GraduationCap, matches: [] }` using a prefix match for `/speaking/*`, routes `/speaking`, `/speaking/:lessonId`, `/speaking/:lessonId/class`, `/speaking/:lessonId/sessions/:sessionId`), `src/i18n/zh-TW.ts`, `src/i18n/en.ts`
- Test: `src/components/SpeakingLessons/SpeakingLessonsPage.test.tsx`

**Interfaces:**
- Consumes: `listLessons`, `getSignedUrl` (Task 6), `useLessonUpload` (Task 6).
- Produces: `useSpeakingLessons(): { lessons: SpeakingLesson[]; isLoading: boolean; error?: string; refresh(): Promise<void> }`; default export `SpeakingLessonsPage`.

Layout per spec §6 (cover card grid: 2 cols mobile, 3+ desktop; segmented filter 全部/正課/故事/會話/發音/其他; search on `titleEn`/`titleZh`; hero = lesson with newest `latestClassDate` and status ready; card badge "✓ 說了 N 分鐘 · 上過 K 次"; cards in `uploading/preparing/failed` show status + retry; empty state explains uploading OIKID PDFs; hidden `<input type="file" accept="application/pdf" multiple>` behind 新增課程). Nav: `isNavItemActive` must treat `/speaking/...` as active (add a `prefix` check for this item).

- [ ] **Step 1: Write failing tests:** renders cards sorted by `latestClassDate` desc; filter "故事" shows only `story`; search "cindy" matches `titleEn` case-insensitively; hero shows the newest ready lesson; a `failed` card shows a retry button that calls `retry`; selecting 2 files calls `enqueue` with both; empty list shows the empty state.
- [ ] **Step 2: Run** `npx vitest run src/components/SpeakingLessons/SpeakingLessonsPage.test.tsx` → FAIL.
- [ ] **Step 3: Implement** page, card, queue, hook, routes, nav, i18n keys (`nav.speaking` = "口說課" / "Speaking").
- [ ] **Step 4: Run** → PASS; `npm run lint` → no errors.
- [ ] **Step 5: Commit** `git commit -m "feat(speaking): add course list and upload UI"`.

---

### Task 9: Pre-class card page

**Files:**
- Create: `src/components/SpeakingLessons/LessonDetailPage.tsx`
- Test: `src/components/SpeakingLessons/LessonDetailPage.test.tsx`

**Interfaces:**
- Consumes: `getLesson`, `listSessions`, `deleteLesson`, `getSignedUrl` (Task 6); `ConfirmModal` (`src/components/common/ConfirmModal.tsx`).
- Produces: route `/speaking/:lessonId` → navigates to `/speaking/:lessonId/class` on start.

Shows cover, summary, keywords (word + meaningZh), "戴耳機效果最好" hint, 開始上課, past sessions list (date, speaking minutes) linking to results, 重新備課, 刪除課程 (confirm). Mic permission is checked here via `navigator.permissions.query({ name: "microphone" })` when available; when state is `denied`, show how to enable it and disable 開始上課.

- [ ] **Step 1: Write failing tests:** shows keywords and summary; lists sessions newest first with links; mic `denied` → start disabled and help text shown, and no `apiFetch` call; delete asks for confirmation then calls `deleteLesson` and navigates to `/speaking`; lesson not ready → start disabled with status text.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(speaking): add pre-class lesson card"`.

---

### Task 10: Classroom page

**Files:**
- Create: `src/components/SpeakingLessons/ClassroomPage.tsx`, `src/components/SpeakingLessons/TeacherOrb.tsx`, `src/components/SpeakingLessons/PhaseProgress.tsx`
- Test: `src/components/SpeakingLessons/ClassroomPage.test.tsx`

**Interfaces:**
- Consumes: `useSpeakingSession` (Task 7), `getLesson`, `getSignedUrl`.
- Produces: route `/speaking/:lessonId/class`; on `phase === "saved"` navigates to `/speaking/:lessonId/sessions/:sessionId`.

Layout per spec §6 option A: top bar (title, 4-segment `PhaseProgress` with done/current/upcoming, no countdown, 結束 button); large current page image (prev/next arrows for manual paging; teacher `show_page` overrides); bottom row: `TeacherOrb` (glow scales with `teacherLevel`; static under `prefers-reduced-motion`), last exchange captions only, mic indicator (green pulse while `studentSpeaking`). Connecting / error / reconnect states shown inline.

- [ ] **Step 1: Write failing tests** (mock the hook): `phase: "reconnecting"` shows a 重新連線 button that calls `reconnect`; shows only the last teacher + student lines; `PhaseProgress` marks segments before `segmentIndex` done; clicking 結束 calls `end`; `currentPage` change swaps the image; `phase: "saved"` navigates to the results route; `phase: "error"` shows the error and a back link.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(speaking): add classroom view"`.

---

### Task 11: Results page

**Files:**
- Create: `src/components/SpeakingLessons/SessionResultPage.tsx`
- Test: `src/components/SpeakingLessons/SessionResultPage.test.tsx`

**Interfaces:**
- Consumes: `getSession`, `getLesson`, `deleteSession`, `getSignedUrl` (Task 6); `getPendingAudio`, `retryPendingAudio` (Task 7).
- Produces: route `/speaking/:lessonId/sessions/:sessionId`.

Top: "你今天說了 N 分鐘!" (`Math.max(1, round(studentSpeakingSec/60))`, show seconds when < 60), keywords used as chips, one encouragement line chosen from the session (e.g. her longest utterance quoted), 再上一次 → `/speaking/:lessonId/class`. Bottom "上課紀錄": transcript (student/teacher colors), each `Recast` shown inline under the nearest student line as "更好的說法: …", `<audio>` player from signed URL; clicking a transcript line seeks to `startMs/1000`; 刪除這次紀錄 with confirm.

- [ ] **Step 1: Write failing tests:** minutes text for 660 s → "11 分鐘"; 45 s → "45 秒"; clicking a line sets `audio.currentTime` to `startMs/1000`; recasts render under the closest preceding student line; no `audioPath` → shows "錄音上傳失敗" with retry when a blob is available, otherwise "沒有錄音"; delete confirms then calls `deleteSession` and navigates to `/speaking/:lessonId`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(speaking): add session results page"`.

---

### Task 12: Full verification and a real lesson

**Files:** none new (fixes only).

- [ ] **Step 1:** `npm run lint && npm run test && npm run build` → all succeed. `cd server && npm test && npm run build` → all succeed.
- [ ] **Step 2:** `npm run dev`, sign in, upload `server/oikid-materials/20261127_2000_7430724_[FW 歷史人文] Cindy Gets A New Pet - Cindy得到新寵物.pdf`; expect the card to go preparing → ready within ~1 minute and the rules page to be skipped.
- [ ] **Step 3:** Upload the same file again → no new prepare request (network tab), and `classIds` still has one entry (same classId is not duplicated). Upload `20250307_..._Clothes, seasons and places` then `20261113_..._Clothes, seasons and places` → one card, two `classDates`.
- [ ] **Step 4:** Start the class, talk for ~2 minutes, verify page turns follow the teacher, captions show one exchange, interrupting the teacher works; press 結束; results page shows transcript, recasts, playable audio, and seeking works.
- [ ] **Step 5:** Ask Victor to try one class on Ollie's device (with and without headphones) and report self-interruptions or latency; adjust `eagerness` only if needed.
- [ ] **Step 6: Commit** any fixes `git commit -m "fix(speaking): ..."`.
