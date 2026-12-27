import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SentenceInput } from "./SentenceInput";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

function enterText(textarea: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  setter?.call(textarea, value);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe("SentenceInput", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    // jsdom lacks the native dialog lifecycle.
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  });

  it("focuses the modal editor, preserves drafts and blocks dismissal during processing", () => {
    const onClose = vi.fn();
    const render = (isOpen: boolean, isProcessing = false) => act(() => root.render(
      <SentenceInput isOpen={isOpen} isProcessing={isProcessing} onClose={onClose}
        onSubmit={vi.fn()} error="Try again" />,
    ));
    render(true);
    const dialog = container.querySelector("dialog")!;
    const textarea = container.querySelector("textarea")!;
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(textarea);
    expect(dialog.querySelector('[role="alert"]')?.textContent).toBe("Try again");
    act(() => enterText(textarea, "Draft"));
    render(true, true);
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(onClose).not.toHaveBeenCalled();
    render(true);
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(onClose).toHaveBeenCalledOnce();
    render(false);
    expect(dialog.open).toBe(false);
    render(true);
    expect(textarea.value).toBe("Draft");
  });

  it("keeps the submitted text and panel open when processing fails", async () => {
    const onSubmit = vi.fn().mockResolvedValue(false);
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        <SentenceInput
          isOpen
          isProcessing={false}
          onSubmit={onSubmit}
          onClose={onClose}
        />,
      );
    });

    const textarea = container.querySelector("textarea")!;
    act(() => enterText(textarea, "Keep this paragraph."));
    const submitButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("分句並翻譯"),
    )!;

    await act(async () => {
      submitButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onSubmit).toHaveBeenCalledWith("Keep this paragraph.");
    expect(onClose).not.toHaveBeenCalled();
    expect(container.querySelector("textarea")?.value).toBe(
      "Keep this paragraph.",
    );
  });

  it("clears and closes only after a successful submission", async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        <SentenceInput
          isOpen
          isProcessing={false}
          onSubmit={onSubmit}
          onClose={onClose}
        />,
      );
    });

    const textarea = container.querySelector("textarea")!;
    act(() => enterText(textarea, "Saved paragraph."));
    const submitButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("分句並翻譯"),
    )!;

    await act(async () => {
      submitButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(container.querySelector("textarea")?.value).toBe("");
  });

  it("does not clear newer input when an older successful submit resolves", async () => {
    const submitting = deferred<boolean>();
    const onSubmit = vi.fn().mockReturnValue(submitting.promise);
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        <SentenceInput
          isOpen
          isProcessing={false}
          onSubmit={onSubmit}
          onClose={onClose}
        />,
      );
    });

    const textarea = container.querySelector("textarea")!;
    act(() => enterText(textarea, "Submitted paragraph."));
    const submitButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("分句並翻譯"),
    )!;
    act(() => {
      submitButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    act(() => enterText(textarea, "A newer draft."));

    await act(async () => submitting.resolve(true));

    expect(onClose).not.toHaveBeenCalled();
    expect(container.querySelector("textarea")?.value).toBe("A newer draft.");
  });
});
