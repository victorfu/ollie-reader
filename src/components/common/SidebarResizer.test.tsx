import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSidebarWidth } from "../../hooks/useSidebarWidth";
import { SidebarResizer } from "./SidebarResizer";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const renders = vi.fn();

function Layout() {
  const layout = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useSidebarWidth();
  renders();
  return (
    <div ref={layout} id="layout" style={{ "--app-sidebar-w": `${width}px` } as React.CSSProperties}>
      <SidebarResizer layoutRef={layout} width={width} onResize={setWidth} />
    </div>
  );
}

const mount = () => act(() => root.render(<Layout />));
const handle = () => host.querySelector<HTMLElement>('[role="separator"]')!;
const shown = () => host.querySelector<HTMLElement>("#layout")!.style.getPropertyValue("--app-sidebar-w");
const pointer = (type: string, clientX: number) => act(() => {
  handle().dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX, button: 0 }), { pointerId: 1, isPrimary: true }));
});
const press = (key: string) => act(() => {
  handle().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
});

beforeEach(() => {
  localStorage.clear();
  renders.mockClear();
  HTMLElement.prototype.setPointerCapture = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  Reflect.deleteProperty(HTMLElement.prototype, "setPointerCapture");
});

it("follows the pointer without re-rendering the page, then remembers the width", () => {
  mount();
  expect(shown()).toBe("224px");
  const before = renders.mock.calls.length;
  pointer("pointerdown", 224);
  pointer("pointermove", 260);
  pointer("pointermove", 284);
  expect(shown()).toBe("284px");
  expect(renders).toHaveBeenCalledTimes(before);
  pointer("pointerup", 284);
  expect(handle().getAttribute("aria-valuenow")).toBe("284");
  act(() => root.unmount());
  root = createRoot(host);
  mount();
  expect(shown()).toBe("284px");
});

it("stops at the minimum and maximum widths", () => {
  mount();
  pointer("pointerdown", 224);
  pointer("pointermove", 0);
  expect(shown()).toBe("200px");
  pointer("pointermove", 2000);
  expect(shown()).toBe("360px");
  pointer("pointerup", 2000);
  expect(handle().getAttribute("aria-valuenow")).toBe("360");
});

it("restores the previous width when the drag is interrupted", () => {
  mount();
  pointer("pointerdown", 224);
  pointer("pointermove", 300);
  pointer("pointercancel", 300);
  expect(shown()).toBe("224px");
  pointer("pointermove", 340);
  expect(shown()).toBe("224px");
});

it("supports the keyboard and resets on double click", () => {
  mount();
  press("ArrowRight");
  expect(shown()).toBe("240px");
  press("ArrowLeft");
  press("ArrowLeft");
  press("ArrowLeft");
  expect(shown()).toBe("200px");
  press("End");
  expect(shown()).toBe("360px");
  press("Home");
  expect(shown()).toBe("200px");
  act(() => { handle().dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); });
  expect(shown()).toBe("224px");
});

it.each([["9999", "360px"], ["12", "200px"], ["wide", "224px"], ["", "224px"]])(
  "reads a saved width of %j as %s", (saved, expected) => {
    localStorage.setItem("ollie-sidebar-width", saved);
    mount();
    expect(shown()).toBe(expected);
  },
);
