import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { WindowedPage } from "./WindowedPage";

vi.mock("react-pdf", () => ({
  Page: ({ renderMode, renderTextLayer, renderAnnotationLayer }: {
    renderMode: string; renderTextLayer: boolean; renderAnnotationLayer: boolean;
  }) => <>
    {renderMode === "canvas" && <canvas />}
    {renderTextLayer && <span>searchable</span>}
    {renderAnnotationLayer && <a href="#next">next</a>}
  </>,
}));

it("releases offscreen canvases and annotations without replacing searchable text", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let intersect!: (inside: boolean) => void;
  const disconnect = vi.fn();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(notify: (entries: { isIntersecting: boolean }[]) => void) {
      intersect = inside => notify([{ isIntersecting: inside }]);
    }
    observe() {}
    disconnect = disconnect;
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  const container = createRef<HTMLDivElement>();
  try {
    act(() => root.render(<div ref={container}><WindowedPage pageNumber={9} root={container} /></div>));
    const span = host.querySelector("span");
    expect(span?.textContent).toBe("searchable");
    expect(host.querySelector("canvas")).toBeNull();
    act(() => intersect(true));
    expect(host.querySelector("canvas")).not.toBeNull();
    expect(host.querySelector("a")).not.toBeNull();
    act(() => intersect(false));
    expect(host.querySelector("canvas, a")).toBeNull();
    expect(host.querySelector("span")).toBe(span);
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
  expect(disconnect).toHaveBeenCalledOnce();
});
