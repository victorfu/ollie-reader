import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const confetti = vi.hoisted(() => vi.fn());
vi.mock("canvas-confetti", () => ({ default: confetti }));
vi.mock("../../services/gameService", () => ({ playSound: vi.fn() }));

import { RewardModal } from "./RewardModal";
import { LanguageProvider } from "../../contexts/LanguageContext";
import type { GameReward } from "../../types/game";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  confetti.mockClear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

function renderReward(reward: GameReward) {
  act(() =>
    root.render(
      <LanguageProvider>
        <RewardModal reward={reward} onClaim={vi.fn()} />
      </LanguageProvider>,
    ),
  );
}

describe("RewardModal", () => {
  it("labels a replay reward and shows the credited amount", () => {
    renderReward({
      expGained: 50,
      isNewHighScore: false,
      coinsGained: 32,
      isReplay: true,
    });
    expect(container.textContent).toContain("+32 扭蛋代幣");
    expect(container.textContent).toContain("重玩獎勵");
  });

  it("does not label a first clear as a replay", () => {
    renderReward({ expGained: 50, isNewHighScore: false, coinsGained: 75 });
    expect(container.textContent).toContain("+75 扭蛋代幣");
    expect(container.textContent).not.toContain("重玩獎勵");
  });

  it("turns every confetti burst off for reduced motion", () => {
    renderReward({ expGained: 50, isNewHighScore: false, newLevel: 2 });
    act(() => vi.advanceTimersByTime(450));
    expect(confetti.mock.calls.length).toBeGreaterThan(1);
    for (const [options] of confetti.mock.calls) {
      expect(options).toEqual(
        expect.objectContaining({ disableForReducedMotion: true }),
      );
    }
  });
});
