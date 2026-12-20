import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SpeechSwitcher } from "./SpeechSwitcher";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

it("shows live counts separately from editable version names", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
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
      onRename={vi.fn()}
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
    expect(container.querySelector<HTMLInputElement>('input[type="text"]')?.value).toBe("My Story");
  } finally {
    act(() => root.unmount());
  }
});
