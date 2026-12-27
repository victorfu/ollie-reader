import { createSpeechDemo } from "../../services/speechDemo";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SpeechDemo } from "./SpeechDemo";

vi.mock("../../hooks/useSpeechState", () => ({
  useSpeechState: () => ({ stopSpeaking: vi.fn() }),
}));
vi.mock("../../services/speechDemo", () => ({ createSpeechDemo: vi.fn() }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

it("names the demo after the speech title instead of the version name", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const speech = {
    id: "a", userId: "u", name: "2026 市賽", title: "Why Is Being Nice So Hard?",
    createdAt: new Date(), updatedAt: new Date(),
  };
  try {
    await act(async () => root.render(<SpeechDemo style="dramatic" speech={speech} disabled={false} />));
    expect(container.querySelector("dialog p")?.textContent).toBe("Why Is Being Nice So Hard?");
    expect(container.querySelector("select")).toBeNull();
    const dialog = container.querySelector("dialog")!;
    dialog.showModal = vi.fn();
    vi.mocked(createSpeechDemo).mockReturnValueOnce(new Promise(() => {}));
    act(() => container.querySelector<HTMLButtonElement>('button[aria-label="開始示範"]')!.click());
    expect(vi.mocked(createSpeechDemo).mock.calls[0][6]).toBe("dramatic");
  } finally {
    act(() => root.unmount());
  }
});

it("switches between sentences and the full script without regenerating or replacing the audio", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const speech = { id: "s", userId: "u", name: "Play", createdAt: new Date(), updatedAt: new Date() };
  const sentences = ["First.", "Second."].map((english, index) => ({
    ...speech, id: String(index), english, chinese: "", speechId: speech.id,
  }));
  function Harness() {
    const [index, navigate] = useState(1);
    return <SpeechDemo speech={speech} style="dramatic" disabled={index >= 0}
      sequence={{ index, sentences, navigate, stop: () => navigate(-1), phase: "playing", getWordDefinition: vi.fn() }} />;
  }
  const mode = (name: string) => Array.from(container.querySelectorAll("dialog[open] button"))
    .find(button => button.textContent === name) as HTMLButtonElement;
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  vi.stubGlobal("URL", { createObjectURL: () => "blob:demo", revokeObjectURL: vi.fn() });
  vi.mocked(createSpeechDemo).mockReset().mockResolvedValue({
    audio: new Blob(["demo"]), source: "cloud", text: "First. Second.",
  });
  try {
    await act(async () => root.render(<Harness />));
    expect(createSpeechDemo).not.toHaveBeenCalled();
    expect(container.querySelector('[aria-label="車用模式"]')).toBeNull();
    await act(async () => mode("整篇").click());
    const audio = container.querySelector("audio")!;
    audio.currentTime = 7;
    expect(mode("整篇").getAttribute("aria-pressed")).toBe("true");
    act(() => mode("逐句").click());
    expect(pause).toHaveBeenCalledOnce();
    expect(container.querySelector('dialog[aria-label="播放模式"]')?.textContent).toContain("2 / 2");
    act(() => mode("整篇").click());
    expect(play).toHaveBeenCalledOnce();
    expect(container.querySelector("audio")).toBe(audio);
    expect(audio.currentTime).toBe(7);
    expect(createSpeechDemo).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  }
});
