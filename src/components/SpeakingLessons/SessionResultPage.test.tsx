import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SpeakingSession } from "../../types/speakingLesson";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getLesson: vi.fn(),
  deleteSession: vi.fn(),
  getSignedUrl: vi.fn(),
  getPendingAudio: vi.fn(),
  retryPendingAudio: vi.fn(),
}));
vi.mock("../../services/speakingLessonService", () => ({
  getSession: mocks.getSession,
  getLesson: mocks.getLesson,
  deleteSession: mocks.deleteSession,
  getSignedUrl: mocks.getSignedUrl,
}));
vi.mock("../../services/pendingSessionAudio", () => ({
  getPendingAudio: mocks.getPendingAudio,
  retryPendingAudio: mocks.retryPendingAudio,
}));
import SessionResultPage from "./SessionResultPage";

const make = (over: Partial<SpeakingSession> = {}): SpeakingSession => ({
  id: "S1", lessonId: "L1", startedAt: new Date(), endedAt: new Date(), durationSec: 900,
  studentSpeakingSec: 660, studentUtteranceCount: 2, keywordsUsed: ["puppy"],
  transcript: [
    { speaker: "teacher", text: "What pet?", startMs: 0, endMs: 1000 },
    { speaker: "student", text: "I have dog", startMs: 2000, endMs: 3000 },
    { speaker: "student", text: "My dog is very big and fluffy", startMs: 6000, endMs: 8000 },
  ],
  corrections: [{ said: "I have dog", better: "I have a dog", atMs: 3500 }],
  audioPath: "a/b.webm", model: "m", ...over,
});

function Loc() { return <div data-testid="loc">{useLocation().pathname}</div>; }
let host: HTMLDivElement, root: Root;
async function render() {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/speaking/L1/sessions/S1"]}>
        <Routes>
          <Route path="/speaking/:lessonId/sessions/:sessionId" element={<SessionResultPage />} />
          <Route path="*" element={<Loc />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
}
const btn = (re: RegExp) =>
  Array.from(host.querySelectorAll("button")).find((b) => re.test(b.textContent ?? "")) as HTMLButtonElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.getSession.mockResolvedValue(make());
  mocks.getLesson.mockResolvedValue({ id: "L1", titleEn: "My Pets" });
  mocks.getSignedUrl.mockResolvedValue("https://x/a.webm");
  mocks.getPendingAudio.mockReturnValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

it("shows minutes for 660 s", async () => {
  await render();
  expect(host.textContent).toContain("11 分鐘");
  expect(host.textContent).toContain("puppy");
});

it("shows seconds below a minute", async () => {
  mocks.getSession.mockResolvedValue(make({ studentSpeakingSec: 45 }));
  await render();
  expect(host.textContent).toContain("45 秒");
});

it("quotes the longest student utterance", async () => {
  await render();
  expect(host.textContent).toContain("My dog is very big and fluffy");
});

it("clicking a line seeks the audio", async () => {
  await render();
  const audio = host.querySelector("audio") as HTMLAudioElement;
  expect(audio.getAttribute("src")).toBe("https://x/a.webm");
  await act(async () => btn(/My dog is very big/).click());
  expect(audio.currentTime).toBe(6);
});

it("seeking subtracts the recording offset so lines land on the right audio", async () => {
  mocks.getSession.mockResolvedValue(make({ recordingOffsetMs: 1500 }));
  await render();
  const audio = host.querySelector("audio") as HTMLAudioElement;
  await act(async () => btn(/My dog is very big/).click());
  expect(audio.currentTime).toBe(4.5);
});

it("renders a recast under the closest preceding student line", async () => {
  await render();
  const lines = Array.from(host.querySelectorAll("[data-testid='line']"));
  const first = lines.find((l) => l.textContent?.includes("I have dog"))!;
  const second = lines.find((l) => l.textContent?.includes("very big"))!;
  expect(first.textContent).toContain("更好的說法");
  expect(first.textContent).toContain("I have a dog");
  expect(second.textContent).not.toContain("更好的說法");
});

it("places a recast before every student line under the first one", async () => {
  mocks.getSession.mockResolvedValue(make({ corrections: [{ said: "x", better: "early fix", atMs: 100 }] }));
  await render();
  const first = Array.from(host.querySelectorAll("[data-testid='line']")).find((l) => l.textContent?.includes("I have dog"))!;
  expect(first.textContent).toContain("early fix");
});

it("shows upload failure with retry when a blob is pending", async () => {
  mocks.getSession.mockResolvedValue(make({ audioPath: undefined }));
  mocks.getPendingAudio.mockReturnValue(new Blob(["x"]));
  mocks.retryPendingAudio.mockResolvedValue("a/b.webm");
  await render();
  expect(host.textContent).toContain("錄音上傳失敗");
  mocks.getSession.mockResolvedValue(make());
  await act(async () => btn(/重試/).click());
  expect(mocks.retryPendingAudio).toHaveBeenCalledWith("S1");
  expect(mocks.getSession).toHaveBeenCalledTimes(2);
  expect(host.querySelector("audio")).not.toBeNull();
});

it("shows no recording when nothing is pending", async () => {
  mocks.getSession.mockResolvedValue(make({ audioPath: undefined }));
  await render();
  expect(host.textContent).toContain("沒有錄音");
  expect(host.textContent).not.toContain("錄音上傳失敗");
});

it("delete confirms, deletes, and navigates to the lesson", async () => {
  mocks.deleteSession.mockResolvedValue(undefined);
  await render();
  await act(async () => btn(/刪除這次紀錄/).click());
  expect(mocks.deleteSession).not.toHaveBeenCalled();
  const confirm = Array.from(host.querySelectorAll("dialog button")).find((b) => b.textContent === "刪除") as HTMLButtonElement;
  await act(async () => confirm.click());
  expect(mocks.deleteSession).toHaveBeenCalledWith("S1");
  expect(host.querySelector("[data-testid='loc']")?.textContent).toBe("/speaking/L1");
});

it("shows a friendly inline error when delete fails", async () => {
  mocks.deleteSession.mockRejectedValue(new Error("boom"));
  await render();
  await act(async () => btn(/刪除這次紀錄/).click());
  const confirm = Array.from(host.querySelectorAll("dialog button")).find((b) => b.textContent === "刪除") as HTMLButtonElement;
  await act(async () => confirm.click());
  expect(host.textContent).toContain("刪除失敗");
  expect(host.textContent).not.toContain("boom");
});

it("shows not-found with a back link", async () => {
  mocks.getSession.mockResolvedValue(null);
  await render();
  expect(host.textContent).toContain("找不到這次上課紀錄");
  expect(host.querySelector("a[href='/speaking']")).not.toBeNull();
});

it("再上一次 links to the class", async () => {
  await render();
  expect(host.querySelector("a[href='/speaking/L1/class']")).not.toBeNull();
});
