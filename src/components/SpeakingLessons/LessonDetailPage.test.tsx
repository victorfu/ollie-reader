import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SpeakingLesson, SpeakingSession } from "../../types/speakingLesson";

const mocks = vi.hoisted(() => ({
  getLesson: vi.fn(),
  listSessions: vi.fn(),
  deleteLesson: vi.fn(),
  getSignedUrl: vi.fn(),
  reprepare: vi.fn(),
  apiFetch: vi.fn(),
  speak: vi.fn(),
  items: [] as unknown[],
}));
vi.mock("../../services/speakingLessonService", () => ({
  getLesson: mocks.getLesson,
  listSessions: mocks.listSessions,
  deleteLesson: mocks.deleteLesson,
  getSignedUrl: mocks.getSignedUrl,
}));
vi.mock("../../hooks/useLessonUpload", () => ({
  useLessonUpload: () => ({ items: mocks.items, reprepare: mocks.reprepare }),
}));
vi.mock("../../utils/apiUtil", () => ({ apiFetch: mocks.apiFetch }));
vi.mock("../../hooks/useSpeechState", () => ({
  useSpeechState: () => ({
    speak: mocks.speak, stopSpeaking: vi.fn(), isSpeaking: false, isLoadingAudio: false, speakingText: null,
  }),
}));
import LessonDetailPage from "./LessonDetailPage";

const lesson = (over: Partial<SpeakingLesson> = {}): SpeakingLesson => ({
  id: "L1", classIds: [], classDates: [], latestClassDate: "2026-01-01", category: "regular",
  titleEn: "My Pets", titleZh: "我的寵物", sourceFileName: "a.pdf", pageCount: 1, pdfFileId: "pdf1", pageTexts: [],
  status: "ready", sessionCount: 0,
  topicCard: { summary: "Talk about pets.", keywords: [{ word: "puppy", meaningZh: "小狗" }] },
  ...over,
} as SpeakingLesson);
const session = (id: string, endedAt: string, sec: number): SpeakingSession => ({
  id, lessonId: "L1", startedAt: new Date(endedAt), endedAt: new Date(endedAt), durationSec: sec,
  studentSpeakingSec: sec, studentUtteranceCount: 1, keywordsUsed: [], transcript: [], corrections: [], model: "m",
});

function Loc() { return <div data-testid="loc">{useLocation().pathname}</div>; }

let host: HTMLDivElement, root: Root;
async function render() {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/speaking/L1"]}>
        <Routes>
          <Route path="/speaking/:lessonId" element={<LessonDetailPage />} />
          <Route path="*" element={<Loc />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
}
const setMic = (state: string | "throw" | "none") => {
  if (state === "none") { Object.defineProperty(navigator, "permissions", { value: undefined, configurable: true }); return; }
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: { query: state === "throw" ? vi.fn().mockRejectedValue(new Error("x")) : vi.fn().mockResolvedValue({ state, addEventListener() {}, removeEventListener() {} }) },
  });
};
const btn = (text: string) => Array.from(host.querySelectorAll("button, a")).find((b) => b.textContent?.includes(text)) as HTMLElement | undefined;
const click = (el?: Element | null) => act(async () => { (el as HTMLElement).click(); });

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  mocks.items = [];
  mocks.getLesson.mockResolvedValue(lesson());
  mocks.listSessions.mockResolvedValue([]);
  mocks.getSignedUrl.mockResolvedValue("https://img/c.png");
  setMic("prompt");
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.resetAllMocks(); });

it("shows summary and keywords", async () => {
  await render();
  expect(host.textContent).toContain("Talk about pets.");
  expect(host.textContent).toContain("puppy");
  expect(host.textContent).toContain("小狗");
  expect(host.textContent).toContain("戴耳機效果最好");
});

it("plays a keyword's pronunciation from its chip", async () => {
  await render();
  const button = host.querySelector<HTMLButtonElement>("button[aria-label='播放：puppy']");
  expect(button).not.toBeNull();
  act(() => button!.click());
  expect(mocks.speak).toHaveBeenCalledWith("puppy");
});

it("lists sessions newest first with result links", async () => {
  mocks.listSessions.mockResolvedValue([session("s2", "2026-02-02T10:00:00", 200), session("s1", "2026-01-01T10:00:00", 20)]);
  await render();
  const links = Array.from(host.querySelectorAll("a[href*='/sessions/']")).map((a) => a.getAttribute("href"));
  expect(links).toEqual(["/speaking/L1/sessions/s2", "/speaking/L1/sessions/s1"]);
  expect(host.textContent).toContain("3 分鐘");
  expect(host.textContent).toContain("20 秒");
});

it("start navigates to the class route", async () => {
  await render();
  expect(btn("開始上課")?.getAttribute("href")).toBe("/speaking/L1/class");
});

it("mic denied disables start, shows help, never calls apiFetch", async () => {
  setMic("denied");
  await render();
  expect(host.querySelector("a[href$='/class']")).toBeNull();
  expect((btn("開始上課") as HTMLButtonElement).disabled).toBe(true);
  expect(host.textContent).toContain("麥克風");
  expect(mocks.apiFetch).not.toHaveBeenCalled();
});

it("treats unsupported or throwing permissions as allowed", async () => {
  setMic("throw");
  await render();
  expect(btn("開始上課")?.getAttribute("href")).toBe("/speaking/L1/class");
});

it("not-ready lesson disables start with status text", async () => {
  mocks.getLesson.mockResolvedValue(lesson({ status: "preparing" }));
  await render();
  expect((btn("開始上課") as HTMLButtonElement).disabled).toBe(true);
  expect(host.textContent).toContain("準備中");
});

it("delete confirms, calls deleteLesson, navigates to /speaking", async () => {
  mocks.deleteLesson.mockResolvedValue(undefined);
  await render();
  await click(btn("刪除課程"));
  expect(mocks.deleteLesson).not.toHaveBeenCalled();
  const confirm = Array.from(host.querySelectorAll("dialog button")).find((b) => b.textContent?.includes("確認") || b.textContent?.includes("刪除"));
  await click(confirm);
  expect(mocks.deleteLesson).toHaveBeenCalledWith("L1");
  expect(host.querySelector("[data-testid=loc]")?.textContent).toBe("/speaking");
});

it("delete failure shows a friendly error", async () => {
  mocks.deleteLesson.mockRejectedValue(new Error("secret internal"));
  await render();
  await click(btn("刪除課程"));
  await click(Array.from(host.querySelectorAll("dialog button")).find((b) => b.textContent?.includes("確認") || b.textContent?.includes("刪除")));
  expect(host.textContent).not.toContain("secret internal");
  expect(host.textContent).toContain("刪除失敗");
});

it("re-prepare calls reprepare", async () => {
  await render();
  await click(btn("重新備課"));
  expect(mocks.reprepare).toHaveBeenCalledWith("L1");
});

it("missing lesson shows a friendly message and back link", async () => {
  mocks.getLesson.mockResolvedValue(null);
  await render();
  expect(host.textContent).toContain("找不到");
  expect(host.querySelector("a[href='/speaking']")).not.toBeNull();
});

it("shows re-prepare progress and disables start", async () => {
  mocks.items = [{ fileName: "a.pdf", lessonId: "L1", state: "rendering" }];
  await render();
  expect(host.textContent).toContain("轉換頁面中");
  expect((btn("開始上課") as HTMLButtonElement).disabled).toBe(true);
});

it("shows failure line and retry calls reprepare", async () => {
  mocks.items = [{ fileName: "a.pdf", lessonId: "L1", state: "failed", error: "raw boom" }];
  await render();
  expect(host.textContent).toContain("重新備課失敗");
  expect(host.textContent).not.toContain("raw boom");
  await click(btn("重試"));
  expect(mocks.reprepare).toHaveBeenCalledWith("L1");
});

it("prepares an uploaded lesson once when it is opened", async () => {
  mocks.getLesson.mockResolvedValue(lesson({ status: "uploaded", topicCard: undefined }));
  await render();
  expect(mocks.reprepare).toHaveBeenCalledTimes(1);
  expect(mocks.reprepare).toHaveBeenCalledWith("L1");
});

it.each(["ready", "failed", "preparing"] as const)("does not auto-prepare a %s lesson", async (status) => {
  mocks.getLesson.mockResolvedValue(lesson({ status }));
  await render();
  expect(mocks.reprepare).not.toHaveBeenCalled();
});

it("does not auto-prepare again after this tab's run failed", async () => {
  mocks.items = [{ fileName: "L1", lessonId: "L1", state: "failed" }];
  mocks.getLesson.mockResolvedValue(lesson({ status: "uploaded", topicCard: undefined }));
  await render();
  expect(mocks.reprepare).not.toHaveBeenCalled();
});

it("picks up a preparation that another visit started", async () => {
  vi.useFakeTimers();
  try {
    mocks.getLesson.mockResolvedValueOnce(lesson({ status: "preparing" }));
    await render();
    expect(host.querySelector("a[href$='/class']")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(host.querySelector("a[href$='/class']")).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
