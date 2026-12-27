import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SpeechDemoPlayer } from "./SpeechDemoPlayer";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
let root: Root;
const button = (name: string) =>
  host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;

const recording = new Blob(["test"]);
function mount(userId = "reader") {
  act(() => root.render(<SpeechDemoPlayer key={userId} url="blob:demo" userId={userId} recording={recording} script="Hello everyone. Good morning." />));
  const audio = host.querySelector("audio")!;
  Object.defineProperty(audio, "duration", { value: 12 });
  act(() => audio.dispatchEvent(new Event("durationchange")));
  return audio;
}

beforeEach(() => {
  root = createRoot(host);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
  localStorage.clear();
});

it("slows the demo without changing pitch or position, and remembers speed per account", () => {
  const audio = mount();
  expect(audio.playbackRate).toBe(0.85);
  expect(audio.preservesPitch).toBe(true);
  audio.currentTime = 6;
  act(() => button("減速 0.05 倍").click());
  expect(audio.playbackRate).toBe(0.8);
  expect(audio.currentTime).toBe(6);
  act(() => root.render(null));
  expect(audio.pause).toHaveBeenCalled();
  expect(mount().playbackRate).toBe(0.8);
  expect(mount("another-reader").playbackRate).toBe(0.85);
});

it("supports presets and bounds fine adjustments", () => {
  const audio = mount();
  const ninety = [...host.querySelectorAll("button")].find(node => node.textContent === "0.9×")!;
  act(() => ninety.click());
  expect(audio.playbackRate).toBe(0.9);
  expect(ninety.getAttribute("aria-pressed")).toBe("true");
  const preset = [...host.querySelectorAll("button")].find(node => node.textContent === "0.7×")!;
  act(() => preset.click());
  expect(audio.playbackRate).toBe(0.7);
  for (let i = 0; i < 6; i++) act(() => button("減速 0.05 倍").click());
  expect(audio.playbackRate).toBe(0.5);
  expect(button("減速 0.05 倍").disabled).toBe(true);
  for (let i = 0; i < 17; i++) act(() => button("加速 0.05 倍").click());
  expect(audio.playbackRate).toBe(1.25);
  expect(button("加速 0.05 倍").disabled).toBe(true);
});

it("allows repetition, bounded skipping and restart on the same recording", () => {
  const audio = mount();
  act(() => button("循環播放").click());
  expect(audio.loop).toBe(true);
  act(() => button("倒退 5 秒").click());
  expect(audio.currentTime).toBe(0);
  act(() => button("快轉 5 秒").click());
  expect(audio.currentTime).toBe(5);
  audio.currentTime = 10;
  act(() => button("快轉 5 秒").click());
  expect(audio.currentTime).toBe(12);
  act(() => button("回到開頭").click());
  expect(audio.currentTime).toBe(0);
  expect(host.querySelector("audio")).toBe(audio);
});

it("shares playback, speed and synchronized captions across the full-screen player", async () => {
  const audio = mount();
  const dialog = host.querySelector("dialog")!;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new Event("close")); };
  const current = () => host.querySelector('[aria-current="true"]')?.textContent;
  expect(current()).toBe("Hello");
  audio.currentTime = 7;
  act(() => audio.dispatchEvent(new Event("timeupdate")));
  expect(current()).toBe("Good");
  const car = button("播放模式");
  expect(car.textContent).toBe("");
  expect(car.parentElement?.dataset.tip).toBe("播放模式");
  act(() => car.click());
  expect(dialog.open).toBe(true);
  expect(dialog.querySelector('[aria-current="true"]')?.textContent).toBe("Good");
  // The full-screen player shows only the English script, without the caption notice.
  expect(dialog.textContent).not.toContain("字幕");
  const select = dialog.querySelector("select")!;
  act(() => {
    select.value = "70";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(audio.playbackRate).toBe(0.7);
  act(() => dialog.querySelector<HTMLButtonElement>('[aria-label="倒退 5 秒"]')!.click());
  expect(audio.currentTime).toBe(2);
  expect(current()).toBe("Hello");
  act(() => dialog.dispatchEvent(new Event("cancel", { cancelable: true })));
  expect(dialog.open).toBe(false);
  expect(host.querySelector("audio")).toBe(audio);
  expect(audio.playbackRate).toBe(0.7);
  expect(audio.pause).not.toHaveBeenCalled();
  act(() => host.querySelector<HTMLInputElement>('[role="switch"]')!.click());
  expect(host.querySelector('[lang="en"]')).toBeNull();
});

it("keeps the full-screen captions moving when word highlighting is off", () => {
  const audio = mount();
  const dialog = host.querySelector("dialog")!;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new Event("close")); };
  const line = () => dialog.querySelector('[lang="en"]')?.textContent;
  act(() => button("播放模式").click());
  const highlight = dialog.querySelector<HTMLButtonElement>('[aria-label="標示目前的字"]')!;
  expect(highlight.getAttribute("aria-pressed")).toBe("true");
  act(() => highlight.click());
  expect(highlight.getAttribute("aria-pressed")).toBe("false");
  expect(line()).toBe("Hello everyone.");
  audio.currentTime = 7;
  act(() => audio.dispatchEvent(new Event("timeupdate")));
  expect(line()).toBe("Good morning.");
  expect(dialog.querySelector('[aria-current="true"]')).toBeNull();
  act(() => dialog.close());
  expect(host.querySelector('[aria-current="true"]')?.textContent).toBe("Good");
});

it("shows the full-screen captions even when the page captions are off", () => {
  mount();
  const dialog = host.querySelector("dialog")!;
  dialog.showModal = () => { dialog.open = true; };
  act(() => host.querySelector<HTMLInputElement>('[role="switch"]')!.click());
  expect(host.querySelector('[lang="en"]')).toBeNull();
  act(() => button("播放模式").click());
  expect(dialog.querySelector('[lang="en"]')?.textContent).toBe("Hello everyone.");
});
