import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Speech } from "../../types/sentencePractice";
import { SpeechTitleEditor } from "./SpeechTitleEditor";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const speech: Speech = {
  id: "a", userId: "u", name: "2026 市賽", createdAt: new Date(), updatedAt: new Date(),
};
const titled: Speech = { ...speech, title: "Why Is Being Nice So Hard?" };
const onSave = vi.fn<(title: string) => Promise<void>>();
const onError = vi.fn();
const onClose = vi.fn();
let container: HTMLDivElement;
let root: Root;

const render = (current: Speech) => act(async () => root.render(
  <SpeechTitleEditor key={current.id} speech={current} onSave={onSave} onError={onError} onClose={onClose} />,
));
const input = () => container.querySelector<HTMLInputElement>("input")!;

async function type(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function press(key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options });
  await act(async () => { input().dispatchEvent(event); });
  return event;
}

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

it("starts from the saved title, not the version name", async () => {
  await render(speech);
  expect(input().value).toBe("");
  expect(input().placeholder).toBe("2026 市賽");
  expect(document.activeElement).toBe(input());
  await render({ ...titled, id: "b" });
  expect(input().value).toBe("Why Is Being Nice So Hard?");
});

it("saves the edited title on Enter and closes", async () => {
  await render(speech);
  await type("  New Title ");
  // The key press must not also activate whatever receives focus next.
  expect((await press("Enter")).defaultPrevented).toBe(true);
  expect(onSave).toHaveBeenCalledExactlyOnceWith("New Title");
  expect(onClose).toHaveBeenCalledOnce();
});

it("ignores Enter while composing and cancels on Escape", async () => {
  await render(speech);
  await type("新標題");
  await press("Enter", { isComposing: true });
  await press("Enter", { keyCode: 229 });
  expect(onSave).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  await press("Escape");
  expect(onClose).toHaveBeenCalledOnce();
  expect(onSave).not.toHaveBeenCalled();
});

it("closes without saving an unchanged title", async () => {
  await render(titled);
  await press("Enter");
  expect(onSave).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledOnce();
});

it("clears the title when emptied", async () => {
  await render(titled);
  await type("  ");
  await press("Enter");
  expect(onSave).toHaveBeenCalledExactlyOnceWith("");
});

it("keeps the focused draft and reports when saving fails", async () => {
  onSave.mockRejectedValue(new Error("offline"));
  await render(speech);
  await type("New Title");
  await press("Enter");
  expect(onError).toHaveBeenCalledOnce();
  expect(onClose).not.toHaveBeenCalled();
  expect(input().value).toBe("New Title");
  expect(input().readOnly).toBe(false);
  expect(document.activeElement).toBe(input());
});

it("lets the reader cancel while a save is still waiting", async () => {
  onSave.mockReturnValue(new Promise(() => {}));
  await render(speech);
  await type("New Title");
  await press("Enter");
  const cancel = container.querySelector<HTMLButtonElement>('button[aria-label="取消"]')!;
  expect(cancel.disabled).toBe(false);
  await act(async () => cancel.click());
  expect(onClose).toHaveBeenCalledOnce();
});

it("never lets a late save close the editor of another speech", async () => {
  let finish!: () => void;
  onSave.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
  await render(speech);
  await type("New Title");
  await press("Enter");
  await render({ ...speech, id: "b", name: "Practice" });
  expect(input().value).toBe("");
  await act(async () => finish());
  expect(onSave).toHaveBeenCalledExactlyOnceWith("New Title");
  expect(onClose).not.toHaveBeenCalled();
});
