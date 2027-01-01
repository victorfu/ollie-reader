import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BookMark } from "../../types/bookMark";
import { MarkLayer } from "./MarkLayer";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

it("draws every highlight and a button only for those with a note", () => {
  const plain: BookMark = { id: "a", page: 1, color: "green", rects: [0.1, 0.2, 0.3, 0.1, 0.1, 0.4, 0.2, 0.1], text: "plain", note: "", createdAt: 1 };
  const noted = { ...plain, id: "b", text: "orbit", note: "around" };
  const onOpenNote = vi.fn();
  act(() => root.render(<MarkLayer marks={[plain, noted, { ...noted, id: "c" }]} onOpenNote={onOpenNote} />));
  expect(host.querySelectorAll("svg[viewBox=\"0 0 1 1\"] > path")).toHaveLength(3);
  expect(host.querySelector("path")!.getAttribute("d")).toBe("M0.1 0.2h0.3v0.1h-0.3zM0.1 0.4h0.2v0.1h-0.2z");
  const buttons = host.querySelectorAll("button");
  expect([...buttons].map((button) => button.style.right)).toEqual(["0.25rem", "2rem"]);
  act(() => buttons[0].click());
  expect(onOpenNote).toHaveBeenCalledWith(noted);
});
