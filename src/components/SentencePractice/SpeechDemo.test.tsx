import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SpeechDemo } from "./SpeechDemo";

vi.mock("../../hooks/useSpeechState", () => ({
  useSpeechState: () => ({ stopSpeaking: vi.fn() }),
}));
vi.mock("../../services/speechDemo", () => ({ createSpeechDemo: vi.fn() }));
vi.mock("./SpeechDemoPlayer", () => ({ SpeechDemoPlayer: () => null }));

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
    await act(async () => root.render(<SpeechDemo speech={speech} disabled={false} />));
    expect(container.querySelector("dialog p")?.textContent).toBe("Why Is Being Nice So Hard?");
  } finally {
    act(() => root.unmount());
  }
});
