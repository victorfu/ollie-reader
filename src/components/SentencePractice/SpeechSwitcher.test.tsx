import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SpeechSwitcher } from "./SpeechSwitcher";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

it("shows live counts separately from editable version names", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const onRename = vi.fn();
  const speeches = ["My Story", "New draft"].map((name, i) => ({
    id: String(i), name, userId: "user", createdAt: new Date(), updatedAt: new Date(),
  }));
  const render = (count: number) => act(async () => root.render(
    <SpeechSwitcher
      speeches={speeches}
      wordCounts={new Map([["0", count]])}
      currentSpeechId="0"
      defaultSpeechId="0"
      onChangeDefault={vi.fn()}
      onSelect={vi.fn()}
      onCreate={vi.fn()}
      onDuplicate={vi.fn()}
      onRename={onRename}
      onDelete={vi.fn()}
    />,
  ));
  try {
    await render(123);
    const trigger = container.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
    expect(trigger.textContent).toContain("123 字");
    await act(async () => trigger.click());
    expect(container.querySelector('[aria-current="true"]')?.textContent).toBe("My Story 123 字");
    expect(container.querySelector("ul")?.textContent).toContain("New draft 0 字");
    await render(125);
    expect(trigger.textContent).toContain("125 字");
    const rename = container.querySelector<HTMLButtonElement>('li button[title]')!;
    await act(async () => rename.click());
    const input = container.querySelector<HTMLInputElement>('input[type="text"]')!;
    expect(input.value).toBe("My Story");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "故事");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    for (const options of [{ isComposing: true }, { keyCode: 229 }, {}]) {
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, ...options }));
      });
      if ("isComposing" in options || "keyCode" in options) expect(onRename).not.toHaveBeenCalled();
    }
    expect(onRename).toHaveBeenCalledExactlyOnceWith("0", "故事");
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(trigger.ariaExpanded).toBe("false");
    expect(document.activeElement).toBe(trigger);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

it.each([
  { title: undefined, heading: "2026 市賽", detail: "123 字" },
  { title: "2026 市賽", heading: "2026 市賽", detail: "123 字" },
  { title: "Why Is Being Nice So Hard?", heading: "Why Is Being Nice So Hard?", detail: "2026 市賽 · 123 字" },
])("opens the version menu from the speech heading ($title)", async ({ title, heading, detail }) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const speech = { id: "a", name: "2026 市賽", title, userId: "user", createdAt: new Date(), updatedAt: new Date() };
  try {
    await act(async () => root.render(
      <SpeechSwitcher
        speeches={[speech]}
        wordCounts={new Map([["a", 123]])}
        currentSpeechId="a"
        defaultSpeechId={null}
        onChangeDefault={vi.fn()}
        onSelect={vi.fn()}
        onCreate={vi.fn()}
        onDuplicate={vi.fn()}
        onRename={vi.fn()}
        onDelete={vi.fn()}
      />,
    ));
    const trigger = container.querySelector<HTMLButtonElement>("h2 button[aria-expanded]")!;
    expect(trigger.textContent).toBe(`版本：${heading} ${detail}`);
    await act(async () => trigger.click());
    expect(trigger.ariaExpanded).toBe("true");
    expect(container.querySelector('[aria-current="true"]')?.textContent).toBe("2026 市賽 123 字");
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
