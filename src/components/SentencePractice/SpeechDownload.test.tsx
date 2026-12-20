import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getFullSpeechText } from "../../services/sentencePracticeService";
import { createSpeechPdf } from "../../utils/speechPdf";
import { SpeechDownload } from "./SpeechDownload";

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

async function render(id: string) {
  await act(async () => {
    root.render(
      <SpeechDownload key={id} speech={{ ...speech, id }} disabled={false} onError={onError} />,
    );
  });
  return container.querySelector("button")!;
}

beforeEach(() => {
  root = createRoot(container);
  vi.clearAllMocks();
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

it("downloads a PDF under a safe version name and releases the URL", async () => {
  const button = await render("a");
  const text = "I’m ready.\nLet’s go!";
  vi.mocked(getFullSpeechText).mockResolvedValueOnce(text);
  const pdf = new Blob(["%PDF"], { type: "application/pdf" });
  vi.mocked(createSpeechPdf).mockResolvedValueOnce(pdf);
  let filename = "";
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    filename = this.download;
  });
  vi.useFakeTimers();
  await act(async () => button.click());
  expect(getFullSpeechText).toHaveBeenCalledWith("user", "a");
  expect(filename).toBe("演講_第一版.pdf");
  expect(createSpeechPdf).toHaveBeenCalledWith(speech.name, text);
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
