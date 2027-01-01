import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { BookMark } from "../types/bookMark";
import { useMarkTool } from "./useMarkTool";

let marks: BookMark[];
let latest: ReturnType<typeof useMarkTool>;
let root: Root;
const save = (mark: BookMark) => { marks = [...marks.filter(({ id }) => id !== mark.id), mark]; };
const remove = (mark: BookMark) => { marks = marks.filter(({ id }) => id !== mark.id); };
function Probe({ url, onRender }: { url: string; onRender: (value: typeof latest) => void }) {
  onRender(useMarkTool({ marks, save, remove }, url));
  return null;
}
const render = (url = "a") => act(() => root.render(<Probe url={url} onRender={(value) => { latest = value; }} />));
const run = (change: () => void) => { act(change); render(); };
const line = (x: number, width: number) => [{ page: 1, text: "t", rects: [x, 0.1, width, 0.02] }];

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  marks = [];
  root = createRoot(document.createElement("div"));
  render();
  run(() => latest.toggle());
});
afterEach(() => act(() => root.unmount()));

it("highlights, recolours and erases, and undoes each step", () => {
  expect(latest.tool).toEqual({ kind: "highlight", color: "yellow" });
  run(() => latest.highlight(line(0.1, 0.5)));
  run(() => latest.choose({ kind: "highlight", color: "pink" }));
  run(() => latest.highlight(line(0.2, 0.1)));
  expect(marks.map(({ color }) => color)).toEqual(["pink"]);
  run(() => latest.choose({ kind: "erase" }));
  run(() => latest.erase(1, 0.9, 0.9));
  expect(marks).toHaveLength(1);
  run(() => latest.erase(1, 0.3, 0.11));
  expect(marks).toEqual([]);
  run(() => latest.undo());
  expect(marks.map(({ color }) => color)).toEqual(["pink"]);
  run(() => latest.undo());
  expect(marks.map(({ color }) => color)).toEqual(["yellow"]);
  run(() => latest.undo());
  expect(marks).toEqual([]);
  expect(latest.canUndo).toBe(false);
});

it("replaces shorter highlights it goes over, except those with a note", () => {
  run(() => latest.highlight(line(0.1, 0.1)));
  run(() => latest.highlight(line(0.3, 0.1)));
  marks = [marks[0], { ...marks[1], note: "keep" }];
  render();
  run(() => latest.highlight(line(0.1, 0.5)));
  expect(marks.map(({ note }) => note)).toEqual(["keep", ""]);
  run(() => latest.undo());
  expect(marks.map(({ rects }) => rects[0]).sort()).toEqual([0.1, 0.3]);
});

it("stops on Escape and when another PDF opens", () => {
  run(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  expect(latest.tool).toBeNull();
  run(() => latest.toggle());
  render("b");
  expect(latest.tool).toBeNull();
});
