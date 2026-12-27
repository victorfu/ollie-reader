import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const speechMocks = vi.hoisted(() => ({ speak: vi.fn() }));

vi.mock("../../hooks/useSpeechState", () => ({
  useSpeechState: () => ({ speak: speechMocks.speak }),
}));

import { ClickableWords } from "./ClickableWords";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe("ClickableWords", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("keeps the definition above a bottom-right playback word and follows scrolling", async () => {
    container.setAttribute("data-playback-content", "");
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      disconnect() {}
    });
    try {
      await act(async () => root.render(
        <ClickableWords text="honest." getWordDefinition={async () => "誠實的"} />,
      ));
      const word = container.querySelector<HTMLElement>(".cursor-pointer")!;
      container.getBoundingClientRect = () => new DOMRect(12, 60, 320, 400);
      word.parentElement!.getBoundingClientRect = () => new DOMRect(250, 390, 80, 60);
      await act(async () => word.click());
      const card = container.querySelector<HTMLElement>("[data-word-popover]")!;
      Object.defineProperties(card, { offsetWidth: { value: 288 }, offsetHeight: { value: 96 } });
      container.dispatchEvent(new Event("scroll"));
      expect(card.style.position).toBe("fixed");
      expect(card.style.left).toBe("44px");
      expect(card.style.top).toBe("288px");
      word.parentElement!.getBoundingClientRect = () => new DOMRect(12, 70, 80, 60);
      container.dispatchEvent(new Event("scroll"));
      expect(card.style.left).toBe("12px");
      expect(card.style.top).toBe("136px");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps playback paused across word changes and signals either close gesture once", async () => {
    const onLookupChange = vi.fn();
    const render = (paused: boolean) => root.render(
      <ClickableWords text="Being honest." playbackPaused={paused}
        onLookupChange={onLookupChange} getWordDefinition={async word => word} />,
    );
    act(() => render(false));
    const [first, last] = container.querySelectorAll<HTMLElement>(".cursor-pointer");
    await act(async () => first.click());
    act(() => render(true));
    await act(async () => last.click());
    expect(onLookupChange.mock.calls).toEqual([[true]]);
    act(() => container.querySelector<HTMLButtonElement>("[data-word-popover] button")!.click());
    expect(container.querySelector("[data-word-popover]")).toBeNull();
    await act(async () => last.click());
    act(() => last.click());
    expect(onLookupChange.mock.calls).toEqual([[true], [false], [true], [false]]);
    expect(speechMocks.speak).not.toHaveBeenCalled();
    await act(async () => first.click());
    act(() => render(false));
    expect(container.querySelector("[data-word-popover]")).toBeNull();
  });

  it("ignores an older definition response after another word is selected", async () => {
    const alpha = deferred<string | null>();
    const beta = deferred<string | null>();
    const getWordDefinition = vi.fn((word: string) =>
      word === "alpha" ? alpha.promise : beta.promise,
    );
    await act(async () => {
      root.render(
        <ClickableWords
          text="Alpha beta"
          getWordDefinition={getWordDefinition}
        />,
      );
    });

    const wordElements = container.querySelectorAll(".cursor-pointer");
    act(() => {
      wordElements[0].dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    act(() => {
      wordElements[1].dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    await act(async () => beta.resolve("definition for beta"));
    expect(container.textContent).toContain("definition for beta");
    expect(container.textContent).toContain("beta");

    await act(async () => alpha.resolve("definition for alpha"));
    expect(container.textContent).toContain("definition for beta");
    expect(container.textContent).not.toContain("definition for alpha");
  });
});

it("closes the previous row, handles Escape first, and dismisses on outside click", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    const lookup = async (word: string) => word;
    act(() => root.render(<>
      <ClickableWords text="First" getWordDefinition={lookup} />
      <ClickableWords text="Second" getWordDefinition={lookup} />
    </>));
    const [first, second] = host.querySelectorAll("button");
    await act(async () => first.click());
    await act(async () => second.click());
    expect(host.querySelectorAll("[data-word-popover]")).toHaveLength(1);
    expect(first.ariaExpanded).toBe("false");
    const escape = new KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true });
    act(() => { document.dispatchEvent(escape); });
    expect(escape.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(second);
    expect(host.querySelector("[data-word-popover]")).toBeNull();
    await act(async () => first.click());
    act(() => document.body.click());
    expect(host.querySelector("[data-word-popover]")).toBeNull();
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
