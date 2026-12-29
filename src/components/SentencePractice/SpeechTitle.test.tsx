import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Speech } from "../../types/sentencePractice";
import { speechDisplayTitle } from "../../utils/speechTitle";
import { SpeechTitle } from "./SpeechTitle";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const speech: Speech = {
  id: "a", userId: "u", name: "2026 市賽", createdAt: new Date(), updatedAt: new Date(),
};
const titled: Speech = { ...speech, title: "Why Is Being Nice So Hard?" };
const onSave = vi.fn<(title: string) => Promise<void>>();
const onError = vi.fn();
let container: HTMLDivElement;
let root: Root;

const render = (current: Speech) => act(async () => root.render(
  <SpeechTitle key={current.id} speech={current} onSave={onSave} onError={onError}>
    <h2>{speechDisplayTitle(current)}</h2>
  </SpeechTitle>,
));
const input = () => container.querySelector<HTMLInputElement>("input");
const heading = () => container.querySelector("h2")?.textContent;

async function edit() {
  await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
  return input()!;
}

async function type(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), value);
    input()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const press = (key: string, options: KeyboardEventInit = {}) => act(async () => {
  input()!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...options }));
});

beforeEach(() => {
  vi.resetAllMocks();
  onSave.mockResolvedValue();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

it("offers to set a title until one is saved", async () => {
  await render(speech);
  expect(heading()).toBe("2026 市賽");
  expect(container.querySelector("button")?.getAttribute("aria-label")).toBe("設定標題");
  await render(titled);
  expect(heading()).toBe("Why Is Being Nice So Hard?");
  expect(container.querySelector("button")?.getAttribute("aria-label")).toBe("編輯標題");
});

it("starts from the saved title, not the version name", async () => {
  await render(speech);
  expect((await edit()).value).toBe("");
  await press("Escape");
  await render(titled);
  expect((await edit()).value).toBe("Why Is Being Nice So Hard?");
});

it("saves the edited title on Enter and returns to the heading", async () => {
  await render(speech);
  await edit();
  await type("  New Title ");
  await press("Enter");
  expect(onSave).toHaveBeenCalledExactlyOnceWith("New Title");
  expect(input()).toBeNull();
});

it("ignores Enter while composing and cancels on Escape", async () => {
  await render(speech);
  await edit();
  await type("新標題");
  await press("Enter", { isComposing: true });
  await press("Enter", { keyCode: 229 });
  expect(onSave).not.toHaveBeenCalled();
  expect(input()).not.toBeNull();
  await press("Escape");
  expect(input()).toBeNull();
  expect(onSave).not.toHaveBeenCalled();
  expect(heading()).toBe("2026 市賽");
});

it("does not save an unchanged title", async () => {
  await render(titled);
  await edit();
  await press("Enter");
  expect(onSave).not.toHaveBeenCalled();
  expect(input()).toBeNull();
});

it("clears the title when emptied", async () => {
  await render(titled);
  await edit();
  await type("  ");
  await press("Enter");
  expect(onSave).toHaveBeenCalledExactlyOnceWith("");
});

it("keeps the input open and reports when saving fails", async () => {
  onSave.mockRejectedValue(new Error("offline"));
  await render(speech);
  await edit();
  await type("New Title");
  await press("Enter");
  expect(onError).toHaveBeenCalledOnce();
  expect(input()?.value).toBe("New Title");
  expect(input()?.disabled).toBe(false);
});

it("drops the draft when the speech changes", async () => {
  await render(speech);
  await edit();
  await type("Draft");
  await render({ ...speech, id: "b", name: "Practice" });
  expect(input()).toBeNull();
  expect(heading()).toBe("Practice");
});

it("keeps keyboard focus on the input after a failed save", async () => {
  onSave.mockRejectedValue(new Error("offline"));
  await render(speech);
  await edit();
  await type("New Title");
  await press("Enter");
  expect(document.activeElement).toBe(input());
});

it("returns keyboard focus to the edit button after saving or cancelling", async () => {
  await render(speech);
  await edit();
  await press("Escape");
  expect(document.activeElement).toBe(container.querySelector("button"));
  await edit();
  await type("New Title");
  await press("Enter");
  expect(document.activeElement).toBe(container.querySelector("button"));
});

it("lets the reader cancel while a save is still waiting", async () => {
  onSave.mockReturnValue(new Promise(() => {}));
  await render(speech);
  await edit();
  await type("New Title");
  await press("Enter");
  const cancel = container.querySelector<HTMLButtonElement>('button[aria-label="取消"]')!;
  expect(cancel.disabled).toBe(false);
  await act(async () => cancel.click());
  expect(input()).toBeNull();
  expect(heading()).toBe("2026 市賽");
});

it("never applies a save that finishes after the speech changed", async () => {
  let finish!: () => void;
  onSave.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
  await render(speech);
  await edit();
  await type("New Title");
  await press("Enter");
  await render({ ...speech, id: "b", name: "Practice" });
  await act(async () => finish());
  expect(onSave).toHaveBeenCalledExactlyOnceWith("New Title");
  expect(input()).toBeNull();
  expect(heading()).toBe("Practice");
});

it("copies the shown title from a button beside it", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  try {
    await render(titled);
    const copy = container.querySelector<HTMLButtonElement>('button[aria-label="複製標題"]')!;
    await act(async () => copy.click());
    expect(writeText).toHaveBeenCalledExactlyOnceWith("Why Is Being Nice So Hard?");
    expect(container.querySelector('[role="status"]')?.textContent).toBe("已複製標題");
    await render({ ...speech, id: "b" });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="複製標題"]')!.click();
    });
    expect(writeText).toHaveBeenLastCalledWith("2026 市賽");
  } finally {
    vi.unstubAllGlobals();
  }
});
