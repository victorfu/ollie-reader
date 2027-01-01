import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SpeakingLesson } from "../../types/speakingLesson";

const m = vi.hoisted(() => ({ openPdfFile: vi.fn(), loadError: false }));
vi.mock("../../services/pdfFileService", () => ({ openPdfFile: m.openPdfFile }));
vi.mock("../../hooks/useAuth", () => ({ useAuth: () => ({ user: { uid: "u" } }) }));
vi.mock("../../hooks/useBookMarks", () => ({
  useBookMarks: () => ({ marks: [1, 2, 2].map((page, id) => ({ id: String(id), page, color: "pink", rects: [0, 0, 1, 1] })) }),
}));
vi.mock("../../utils/pdfConfig", () => ({ pdfDocumentOptions: {} }));
vi.mock("react-pdf", async () => {
  const { useEffect } = await import("react");
  return {
    Document: ({ children, onLoadError }: { children: ReactNode; onLoadError: (e: Error) => void }) => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a document loads once
      useEffect(() => { if (m.loadError) onLoadError(new Error("bad")); }, []);
      return <div>{children}</div>;
    },
    Page: ({ pageNumber }: { pageNumber: number }) => <canvas data-page={pageNumber} />,
  };
});
import { LessonPageView } from "./LessonPageView";

const lesson = { id: "l", sourceFileName: "a.pdf", pageCount: 2, pdfFileId: "sha" } as SpeakingLesson;
let host: HTMLDivElement;
let root: Root;
const render = () => act(async () => root.render(<LessonPageView lesson={lesson} pageIndex={1} />));

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  m.openPdfFile.mockReset().mockResolvedValue(new File(["x"], "a.pdf"));
  m.loadError = false;
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); vi.restoreAllMocks(); });

it("shows the PDF page with the highlights made on it", async () => {
  await render();
  expect(host.querySelector("canvas")?.dataset.page).toBe("2");
  expect(host.querySelectorAll("path")).toHaveLength(2);
});

it("says so when the PDF cannot be loaded or opened", async () => {
  m.openPdfFile.mockRejectedValueOnce(new Error("gone"));
  await render();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("教材載入失敗");
  act(() => root.unmount());
  root = createRoot(host);
  m.loadError = true;
  await render();
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
});
