import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DailyBonusModal } from "./DailyBonusModal";
import { LanguageProvider } from "../../contexts/LanguageContext";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const bonus = { eligible: true, coins: 20, streakDays: 1 };
const buttonNamed = (text: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === text,
  );

function renderModal(over: { error?: string | null; isClaiming?: boolean }) {
  const onClaim = vi.fn();
  const onDismiss = vi.fn();
  act(() =>
    root.render(
      <LanguageProvider>
        <DailyBonusModal
          bonus={bonus}
          onClaim={onClaim}
          onDismiss={onDismiss}
          isClaiming={over.isClaiming}
          error={over.error}
        />
      </LanguageProvider>,
    ),
  );
  return { onClaim, onDismiss };
}

describe("DailyBonusModal", () => {
  it("can be put off without claiming after a failed claim", () => {
    const { onClaim, onDismiss } = renderModal({ error: "尚未入帳" });
    const later = buttonNamed("晚點再領");
    expect(later).toBeDefined();
    act(() => later?.click());
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onClaim).not.toHaveBeenCalled();
  });

  it("can be put off while a claim hangs on a bad connection", () => {
    const { onDismiss } = renderModal({ isClaiming: true });
    const later = buttonNamed("晚點再領");
    expect(later?.disabled).toBe(false);
    act(() => later?.click());
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("still claims from the main button", () => {
    const { onClaim, onDismiss } = renderModal({});
    act(() => buttonNamed("開心收下！")?.click());
    expect(onClaim).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
