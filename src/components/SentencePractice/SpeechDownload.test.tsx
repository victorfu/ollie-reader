import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getFullSpeechText } from "../../services/sentencePracticeService";
import { generateTranslationText } from "../../services/translationClient";
import { createSpeechPdf } from "../../utils/speechPdf";
import { SpeechDownload } from "./SpeechDownload";

vi.mock("../../services/translationClient", () => ({ generateTranslationText: vi.fn() }));
vi.mock("../../utils/speechPdf", () => ({ createSpeechPdf: vi.fn() }));
vi.mock("../../services/sentencePracticeService", () => ({
  getFullSpeechText: vi.fn(),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const speech = {
  id: "a", userId: "user", name: "演講/第一版",
  createdAt: new Date(), updatedAt: new Date(),
};
const container = document.createElement("div");
const onError = vi.fn();
let root: Root;

async function render(id: string, name = speech.name, title?: string) {
  await act(async () => {
    root.render(
      <SpeechDownload key={id} speech={{ ...speech, id, name, title }} disabled={false} onError={onError} />,
    );
  });
  return container.querySelector("button")!;
}

beforeEach(() => {
  root = createRoot(container);
  vi.resetAllMocks();
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => "blob:speech");
    static revokeObjectURL = vi.fn();
  });
});

afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([
  ["演講/第一版", "Speech/First Edition", "Speech_First Edition"],
  ["My Dream", "My Dream", "My Dream"],
  ["預設", "English Speech", "English Speech"],
  ["我的夢想", "English Speech", "English Speech"],
])("uses an English title and local download date for %s", async (name, title, safeName) => {
  const button = await render("a", name);
  vi.mocked(generateTranslationText).mockResolvedValueOnce(
    name === "我的夢想" ? "仍是中文" : title,
  );
  const text = "I’m ready.\nLet’s go!";
  vi.mocked(getFullSpeechText).mockResolvedValueOnce(text);
  const pdf = new Blob(["%PDF"], { type: "application/pdf" });
  vi.mocked(createSpeechPdf).mockResolvedValueOnce(pdf);
  let filename = "";
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    filename = this.download;
  });
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 2, 0, 5));
  await act(async () => button.click());
  expect(getFullSpeechText).toHaveBeenCalledWith("user", "a");
  if (name === "My Dream" || name === "預設") {
    expect(generateTranslationText).not.toHaveBeenCalled();
  } else {
    expect(generateTranslationText).toHaveBeenCalledWith("speech_title", name, expect.any(AbortSignal));
  }
  expect(filename).toBe(`${safeName} - 2026-01-02.pdf`);
  expect(createSpeechPdf).toHaveBeenCalledWith(title, text, "2026-01-02");
  expect(URL.createObjectURL).toHaveBeenCalledWith(pdf);
  vi.advanceTimersByTime(1000);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:speech");
});

it("discards a pending download when switching versions", async () => {
  let finish!: (value: string) => void;
  vi.mocked(getFullSpeechText).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const button = await render("a");
  await act(async () => button.click());
  expect(button.disabled).toBe(true);
  await render("b");
  await act(async () => finish("Old text"));
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});

it("reports an empty result without downloading an empty file", async () => {
  vi.mocked(getFullSpeechText).mockResolvedValueOnce("");
  const button = await render("a");
  await act(async () => button.click());
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledOnce();
  expect(button.disabled).toBe(false);
});

it("uses the speech title for the PDF instead of the version name", async () => {
  vi.mocked(getFullSpeechText).mockResolvedValue("Hello.");
  vi.mocked(createSpeechPdf).mockResolvedValue(new Blob());
  const button = await render("t", "2026 市賽", "Why Is Being Nice So Hard?");
  await act(async () => button.click());
  expect(generateTranslationText).not.toHaveBeenCalled();
  expect(vi.mocked(createSpeechPdf).mock.calls[0][0]).toBe("Why Is Being Nice So Hard?");
});
