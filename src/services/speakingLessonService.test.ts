import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const store = new Map<string, Record<string, unknown>>();
  return {
    store,
    auth: { currentUser: { uid: "u1" } as { uid: string } | null },
    remove: vi.fn(async () => ({ error: null })),
    upload: vi.fn(async () => ({ error: null })),
    createSignedUrl: vi.fn(async (p: string) => ({ data: { signedUrl: `signed:${p}` }, error: null })),
    apiFetch: vi.fn(),
  };
});

vi.mock("../utils/firestore", () => {
  const { store } = mocks;
  const ref = (...parts: unknown[]) => {
    const segs = parts.slice(1) as string[];
    const path = segs.join("/");
    return { path, id: segs[segs.length - 1] };
  };
  const snap = (path: string) => ({
    id: path.split("/").pop(),
    exists: () => store.has(path),
    data: () => store.get(path),
  });
  return {
    Timestamp: { fromDate: (d: Date) => ({ toDate: () => d }) },
    collection: ref,
    doc: ref,
    orderBy: (field: string, dir: string) => ({ kind: "order", field, dir }),
    where: (field: string, _op: string, value: unknown) => ({ kind: "where", field, value }),
    query: (col: { path: string }, ...cs: { kind: string; field: string; value?: unknown; dir?: string }[]) => ({ col, cs }),
    getDoc: async (r: { path: string }) => snap(r.path),
    getDocs: async (q: { col: { path: string }; cs: { kind: string; field: string; value?: unknown; dir?: string }[] }) => {
      let paths = [...store.keys()].filter(
        (k) => k.startsWith(`${q.col.path}/`) && !k.slice(q.col.path.length + 1).includes("/"),
      );
      for (const c of q.cs) {
        if (c.kind === "where") paths = paths.filter((p) => store.get(p)![c.field] === c.value);
      }
      const order = q.cs.find((c) => c.kind === "order");
      if (order) {
        paths.sort((a, b) => {
          const x = String(store.get(a)![order.field]);
          const y = String(store.get(b)![order.field]);
          return order.dir === "desc" ? y.localeCompare(x) : x.localeCompare(y);
        });
      }
      return { docs: paths.map(snap), empty: paths.length === 0 };
    },
    setDoc: async (r: { path: string }, data: Record<string, unknown>) => {
      for (const v of Object.values(data)) if (v === undefined) throw new Error("undefined field");
      store.set(r.path, data);
    },
    updateDoc: async (r: { path: string }, data: Record<string, unknown>) => {
      store.set(r.path, { ...store.get(r.path)!, ...data });
    },
    deleteDoc: async (r: { path: string }) => {
      store.delete(r.path);
    },
    deleteField: () => undefined,
  };
});
vi.mock("../utils/firebaseUtil", () => ({ db: {}, auth: mocks.auth }));
vi.mock("../utils/supabaseClient", () => ({
  STORAGE_BUCKET: "audio",
  supabase: {
    storage: {
      from: () => ({ remove: mocks.remove, upload: mocks.upload, createSignedUrl: mocks.createSignedUrl }),
    },
  },
}));
vi.mock("../utils/apiUtil", () => ({ apiFetch: mocks.apiFetch }));

import {
  deleteLesson,
  deleteSession,
  getLesson,
  lessonPagePath,
  addClassToLesson,
  listLessons,
  markLessonReady,
  requestTopicCard,
  saveLesson,
  saveSession,
  sessionAudioPath,
  uploadPageImage,
} from "./speakingLessonService";
import type { SpeakingLesson, SpeakingSession } from "../types/speakingLesson";

function lesson(over: Partial<SpeakingLesson> = {}): SpeakingLesson {
  return {
    id: "L1",
    classIds: [],
    classDates: ["2026-11-01T10:00"],
    latestClassDate: "2026-11-01T10:00",
    category: "regular",
    titleEn: "T",
    sourceFileName: "x.pdf",
    pageCount: 2,
    pagePaths: ["speaking-lessons/u1/materials/L1/0.webp", "speaking-lessons/u1/materials/L1/1.webp"],
    pageTexts: ["a", "b"],
    status: "ready",
    sessionCount: 0,
    ...over,
  };
}

function session(id: string, endedAt: string, over: Partial<SpeakingSession> = {}): SpeakingSession {
  return {
    id,
    lessonId: "L1",
    startedAt: new Date(endedAt),
    endedAt: new Date(endedAt),
    durationSec: 60,
    studentSpeakingSec: 20,
    studentUtteranceCount: 3,
    keywordsUsed: [],
    transcript: [],
    corrections: [],
    model: "m",
    ...over,
  };
}

describe("speakingLessonService", () => {
  beforeEach(() => {
    mocks.store.clear();
    vi.clearAllMocks();
    mocks.auth.currentUser = { uid: "u1" };
  });

  it("builds storage paths", () => {
    expect(lessonPagePath("u1", "lv5-ncl-a5-unit-3", 0)).toBe("speaking-lessons/u1/materials/lv5-ncl-a5-unit-3/0.webp");
    expect(sessionAudioPath("u1", "s1", "audio/webm;codecs=opus")).toBe("speaking-lessons/u1/sessions/s1.webm");
    expect(sessionAudioPath("u1", "s1", "audio/mp4")).toBe("speaking-lessons/u1/sessions/s1.mp4");
  });

  it("round-trips a lesson and lists newest class first", async () => {
    await saveLesson(lesson({ preparedAt: new Date("2026-11-02") }));
    await saveLesson(lesson({ id: "L2", latestClassDate: "2026-11-20T10:00" }));
    expect((await getLesson("L1"))?.preparedAt).toEqual(new Date("2026-11-02"));
    expect((await listLessons()).map((l) => l.id)).toEqual(["L2", "L1"]);
  });

  it("throws when signed out", async () => {
    mocks.auth.currentUser = null;
    await expect(listLessons()).rejects.toThrow(/登入|signed in/i);
  });

  it("uploads page images under the uid", async () => {
    const path = await uploadPageImage("L1", 0, new Blob(["x"], { type: "image/webp" }));
    expect(path).toBe("speaking-lessons/u1/materials/L1/0.webp");
    expect(mocks.upload).toHaveBeenCalledWith(path, expect.any(Blob), { contentType: "image/webp", upsert: true });
  });

  it("labels a JPEG page image (Safari fallback) as .jpg / image/jpeg", async () => {
    const path = await uploadPageImage("L1", 2, new Blob(["x"], { type: "image/jpeg" }));
    expect(path).toBe("speaking-lessons/u1/materials/L1/2.jpg");
    expect(mocks.upload).toHaveBeenCalledWith(path, expect.any(Blob), { contentType: "image/jpeg", upsert: true });
  });

  it("saveSession updates lesson.lastSession and increments sessionCount", async () => {
    await saveLesson(lesson());
    await saveSession(session("s1", "2026-11-05T10:00:00Z"));
    await saveSession(session("s2", "2026-11-06T10:00:00Z", { studentSpeakingSec: 45 }));
    const l = await getLesson("L1");
    expect(l?.sessionCount).toBe(2);
    expect(l?.lastSession).toEqual({ sessionId: "s2", endedAt: new Date("2026-11-06T10:00:00Z"), studentSpeakingSec: 45 });
  });

  it("deleteSession recomputes lastSession from the remaining sessions", async () => {
    await saveLesson(lesson());
    await saveSession(session("s1", "2026-11-05T10:00:00Z"));
    await saveSession(session("s2", "2026-11-06T10:00:00Z", { audioPath: "speaking-lessons/u1/sessions/s2.webm" }));
    await deleteSession("s2");
    expect(mocks.remove).toHaveBeenCalledWith(["speaking-lessons/u1/sessions/s2.webm"]);
    const l = await getLesson("L1");
    expect(l?.sessionCount).toBe(1);
    expect(l?.lastSession?.sessionId).toBe("s1");
    await deleteSession("s1");
    const after = await getLesson("L1");
    expect(after?.sessionCount).toBe(0);
    expect(after?.lastSession).toBeUndefined();
  });

  it("deleteLesson removes page images, session audio and session docs", async () => {
    await saveLesson(lesson());
    await saveSession(session("s1", "2026-11-05T10:00:00Z", { audioPath: "speaking-lessons/u1/sessions/s1.webm" }));
    await saveSession(session("s2", "2026-11-06T10:00:00Z", { audioPath: "speaking-lessons/u1/sessions/s2.mp4" }));
    await saveSession(session("other", "2026-11-06T10:00:00Z", { lessonId: "L9" }));
    await deleteLesson("L1");
    const removed = (mocks.remove.mock.calls as unknown as string[][][]).flatMap((c) => c[0]);
    expect(removed.sort()).toEqual([
      "speaking-lessons/u1/materials/L1/0.webp",
      "speaking-lessons/u1/materials/L1/1.webp",
      "speaking-lessons/u1/sessions/s1.webm",
      "speaking-lessons/u1/sessions/s2.mp4",
    ]);
    expect([...mocks.store.keys()]).toEqual(["users/u1/speakingSessions/other"]);
  });

  it("stores long page text in a subdocument and getLesson restores it", async () => {
    const big = "x".repeat(300_000);
    await saveLesson(lesson({ pageTexts: [big, big] }));
    expect((mocks.store.get("users/u1/speakingLessons/L1")?.pageTexts as string[]).length).toBe(0);
    expect((await getLesson("L1"))?.pageTexts).toEqual([big, big]);
  });

  it("requestTopicCard omits titleZh when undefined and surfaces server detail", async () => {
    mocks.apiFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ topicCard: { summary: "s" }, model: "m" }) });
    await requestTopicCard({ titleEn: "T", titleZh: undefined, category: "other", pages: [] });
    const body = JSON.parse((mocks.apiFetch.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect("titleZh" in body).toBe(false);
    mocks.apiFetch.mockResolvedValueOnce({ ok: false, json: async () => ({ detail: "boom" }) });
    await expect(requestTopicCard({ titleEn: "T", category: "other", pages: [] })).rejects.toThrow("boom");
  });

  it("markLessonReady does not clobber concurrently written fields", async () => {
    await saveLesson(lesson({ status: "preparing" }));
    await saveSession(session("s1", "2026-11-05T10:00:00Z"));
    await addClassToLesson("L1", "c9", "2026-11-09T10:00");
    await markLessonReady("L1", { topicCard: { summary: "s", pages: [], keywords: [], segments: [] }, model: "m", coverPath: "c" });
    const l = await getLesson("L1");
    expect(l).toMatchObject({ status: "ready", preparedWithModel: "m", coverPath: "c", sessionCount: 1, classIds: ["c9"] });
    expect(l?.lastSession?.sessionId).toBe("s1");
  });

  it("saving a listed lesson cannot wipe externally stored text", async () => {
    const big = "x".repeat(300_000);
    await saveLesson(lesson({ pageTexts: [big, big] }));
    const [listed] = await listLessons();
    await expect(saveLesson(listed)).rejects.toThrow();
    expect((await getLesson("L1"))?.pageTexts).toEqual([big, big]);
  });
});
