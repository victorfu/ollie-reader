import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const signed = vi.hoisted(() => vi.fn());
vi.mock("../services/speakingLessonService", () => ({ getSignedUrl: signed }));
import { useCoverUrls } from "./useCoverUrls";

function Probe({ paths }: { paths: string[] }) {
  const urls = useCoverUrls(paths);
  return <div data-testid="out">{JSON.stringify(urls)}</div>;
}

let host: HTMLDivElement, root: Root;
const out = () => JSON.parse(host.textContent ?? "{}");
beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.resetAllMocks(); });

it("keeps a cover requested before the key changed", async () => {
  let resolveA!: (u: string) => void;
  signed.mockImplementation((p: string) => p === "a" ? new Promise((r) => { resolveA = r; }) : Promise.resolve(`u-${p}`));
  await act(async () => root.render(<Probe paths={["a"]} />));
  await act(async () => root.render(<Probe paths={["a", "b"]} />));
  await act(async () => resolveA("u-a"));
  expect(out()).toEqual({ a: "u-a", b: "u-b" });
  expect(signed).toHaveBeenCalledTimes(2);
});

it("shows covers under StrictMode", async () => {
  signed.mockImplementation((p: string) => Promise.resolve(`u-${p}`));
  await act(async () => root.render(<StrictMode><Probe paths={["a"]} /></StrictMode>));
  expect(out()).toEqual({ a: "u-a" });
});
