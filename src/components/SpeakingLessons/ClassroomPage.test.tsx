import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SpeakingLesson } from "../../types/speakingLesson";

const mocks = vi.hoisted(() => ({
  getLesson: vi.fn(),
  getSignedUrl: vi.fn(),
  session: {} as Record<string, unknown>,
  fns: { start: vi.fn(), end: vi.fn(), reconnect: vi.fn(), retrySave: vi.fn(), setCurrentPage: vi.fn() },
}));
vi.mock("../../services/speakingLessonService", () => ({ getLesson: mocks.getLesson, getSignedUrl: mocks.getSignedUrl }));
vi.mock("../../hooks/useSpeakingSession", () => ({ useSpeakingSession: () => ({ ...mocks.session, ...mocks.fns }) }));
import ClassroomPage from "./ClassroomPage";

const lesson = (): SpeakingLesson => ({
  id: "L1", classIds: [], classDates: [], latestClassDate: "2026-01-01", category: "regular",
  titleEn: "My Pets", titleZh: "我的寵物", sourceFileName: "a.pdf", pageCount: 3,
  pagePaths: ["p0", "p1", "p2"], pageTexts: ["", "", ""], status: "ready", sessionCount: 0,
  topicCard: { summary: "", keywords: [], segments: [], pages: [
    { pageIndex: 0, skip: false, visualDescription: "" },
    { pageIndex: 1, skip: true, visualDescription: "" },
    { pageIndex: 2, skip: false, visualDescription: "" },
  ] },
} as unknown as SpeakingLesson);

function Loc() { return <div data-testid="loc">{useLocation().pathname}</div>; }
let host: HTMLDivElement, root: Root;
const setSession = (over: Record<string, unknown>) => {
  mocks.session = { phase: "live", segmentIndex: 0, currentPage: 0, lastExchange: {}, studentSpeaking: false, teacherLevel: 0, saveFailed: false, ...over };
};
async function render() {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/speaking/L1/class"]}>
        <Routes>
          <Route path="/speaking/:lessonId/class" element={<ClassroomPage />} />
          <Route path="*" element={<Loc />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
}
const btn = (text: string) => Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
const click = (el: Element | undefined) => act(async () => { (el as HTMLElement).click(); });

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  mocks.getLesson.mockResolvedValue(lesson());
  mocks.getSignedUrl.mockImplementation(async (p: string) => `https://img/${p}.png`);
  setSession({});
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.clearAllMocks(); });

it("idle shows a start button that calls start (no auto-start)", async () => {
  setSession({ phase: "idle" });
  await render();
  expect(mocks.fns.start).not.toHaveBeenCalled();
  await click(btn("開始"));
  expect(mocks.fns.start).toHaveBeenCalledTimes(1);
});

it("reconnecting shows 重新連線 that calls reconnect", async () => {
  setSession({ phase: "reconnecting" });
  await render();
  await click(btn("重新連線"));
  expect(mocks.fns.reconnect).toHaveBeenCalled();
});

it("shows only the last teacher and student lines", async () => {
  setSession({ lastExchange: { teacher: "What is this?", student: "A puppy" } });
  await render();
  expect(host.textContent).toContain("What is this?");
  expect(host.textContent).toContain("A puppy");
});

it("PhaseProgress marks segments before segmentIndex done", async () => {
  setSession({ segmentIndex: 2 });
  await render();
  const states = Array.from(host.querySelectorAll("[data-state]")).map((e) => e.getAttribute("data-state"));
  expect(states).toEqual(["done", "done", "current", "upcoming"]);
});

it("結束 calls end", async () => {
  await render();
  await click(btn("結束"));
  expect(mocks.fns.end).toHaveBeenCalled();
});

it("currentPage swaps the image", async () => {
  setSession({ currentPage: 2 });
  await render();
  expect(host.querySelector("img")?.getAttribute("src")).toBe("https://img/p2.png");
});

it("next steps over skipped pages", async () => {
  await render();
  await click(host.querySelector("button[aria-label='下一頁']") as Element);
  expect(mocks.fns.setCurrentPage).toHaveBeenCalledWith(2);
});

it("saved navigates to the results route", async () => {
  setSession({ phase: "saved", sessionId: "S9" });
  await render();
  expect(host.querySelector("[data-testid=loc]")?.textContent).toBe("/speaking/L1/sessions/S9");
});

it("error shows a friendly message and a back link, not the raw error", async () => {
  setSession({ phase: "error", error: "ws 1006 boom" });
  await render();
  expect(host.textContent).not.toContain("boom");
  expect(host.querySelector("a[href='/speaking/L1']")).toBeTruthy();
  expect(btn("再試一次")).toBeUndefined();
});

it("error with saveFailed offers retrySave", async () => {
  setSession({ phase: "error", saveFailed: true });
  await render();
  await click(btn("再試一次"));
  expect(mocks.fns.retrySave).toHaveBeenCalled();
});

it("errorKind shows a matching hint, with how-to-enable guidance for a denied mic", async () => {
  setSession({ phase: "error", errorKind: "mic-denied", error: "Microphone unavailable (NotAllowedError)" });
  await render();
  expect(host.textContent).toContain("需要麥克風權限才能上課");
  expect(host.textContent).toContain("麥克風」改成「允許」");
  expect(host.textContent).not.toContain("NotAllowedError");
});

it("quota errorKind does not show the mic guidance", async () => {
  setSession({ phase: "error", errorKind: "quota" });
  await render();
  expect(host.textContent).toContain("使用額度已滿");
  expect(host.textContent).not.toContain("允許");
});
