import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAdventureTimer } from "./useAdventureTimer";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
let hidden: boolean;

function Probe({ paused, onTick }: { paused: boolean; onTick: () => void }) {
  useAdventureTimer(paused, onTick);
  return null;
}

function setHidden(next: boolean) {
  hidden = next;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  Reflect.deleteProperty(document, "hidden");
  vi.useRealTimers();
});

describe("useAdventureTimer", () => {
  it("ticks once a second while the tab is visible", () => {
    const onTick = vi.fn();
    act(() => root.render(<Probe paused={false} onTick={onTick} />));
    act(() => vi.advanceTimersByTime(3_000));
    expect(onTick).toHaveBeenCalledTimes(3);
  });

  it("stops while the tab is hidden and resumes on return", () => {
    const onTick = vi.fn();
    act(() => root.render(<Probe paused={false} onTick={onTick} />));
    act(() => vi.advanceTimersByTime(2_000));

    setHidden(true);
    act(() => vi.advanceTimersByTime(60_000));
    expect(onTick).toHaveBeenCalledTimes(2);

    setHidden(false);
    act(() => vi.advanceTimersByTime(2_000));
    expect(onTick).toHaveBeenCalledTimes(4);
  });

  it("does not start when mounted in a hidden tab", () => {
    hidden = true;
    const onTick = vi.fn();
    act(() => root.render(<Probe paused={false} onTick={onTick} />));
    act(() => vi.advanceTimersByTime(5_000));
    expect(onTick).not.toHaveBeenCalled();
  });

  it("stays stopped while paused, even when the tab becomes visible", () => {
    const onTick = vi.fn();
    act(() => root.render(<Probe paused onTick={onTick} />));
    setHidden(true);
    setHidden(false);
    act(() => vi.advanceTimersByTime(5_000));
    expect(onTick).not.toHaveBeenCalled();
  });

  it("removes its listener and interval on unmount", () => {
    const onTick = vi.fn();
    const remove = vi.spyOn(document, "removeEventListener");
    act(() => root.render(<Probe paused={false} onTick={onTick} />));
    act(() => root.render(<></>));
    expect(remove).toHaveBeenCalledWith(
      "visibilitychange",
      expect.any(Function),
    );
    setHidden(true);
    setHidden(false);
    act(() => vi.advanceTimersByTime(5_000));
    expect(onTick).not.toHaveBeenCalled();
    remove.mockRestore();
  });
});
