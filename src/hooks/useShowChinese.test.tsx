import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { useShowChinese } from "./useShowChinese";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let current: ReturnType<typeof useShowChinese>;

function Harness({ userId }: { userId?: string }) {
  const value = useShowChinese(userId);
  useEffect(() => {
    current = value;
  });
  return null;
}

const render = (userId?: string) => act(() => root.render(<Harness userId={userId} />));

beforeEach(() => {
  localStorage.clear();
  root = createRoot(document.createElement("div"));
});

afterEach(() => act(() => root.unmount()));

it("hides Chinese by default and remembers the reader's choice", () => {
  render("reader");
  expect(current[0]).toBe(false);
  act(() => current[1](true));
  expect(current[0]).toBe(true);

  act(() => root.unmount());
  root = createRoot(document.createElement("div"));
  render("reader");
  expect(current[0]).toBe(true);

  act(() => current[1](false));
  expect(current[0]).toBe(false);
});

it("keeps each account's choice separate", () => {
  render("reader");
  act(() => current[1](true));
  render("other");
  expect(current[0]).toBe(false);
  render("reader");
  expect(current[0]).toBe(true);
});
