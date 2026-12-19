import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { RunOutcome } from "../engine/progress";
import { EnglishUi } from "./EnglishUi";
import { ResultDialog } from "./ResultDialog";
import type { RunRewardSummary } from "./rewards";

beforeAll(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

const CLEARED: RunOutcome = {
  phase: "cleared",
  cakes: 9,
  maxCakes: 12,
  kills: 30,
  waveIndex: 4,
};

describe("ResultDialog explains stars and rewards", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  function render(
    options: {
      outcome?: RunOutcome;
      reward?: RunRewardSummary;
      coinsEarned?: number;
      wrap?: (node: ReactNode) => ReactNode;
    } = {},
  ) {
    const node = (
      <ResultDialog
        outcome={options.outcome ?? CLEARED}
        coinsEarned={options.coinsEarned ?? 0}
        reward={options.reward}
        isSettling={false}
        settlementError={null}
        totalWaves={5}
        onRetry={() => {}}
        onExit={() => {}}
      />
    );
    act(() => root.render(options.wrap ? options.wrap(node) : node));
  }

  it("says what the stars were based on", () => {
    render();

    expect(host.textContent).toContain("蛋糕剩 9 / 12 塊");
    expect(host.textContent).toContain(
      "3 顆星：留住 12 塊 · 2 顆星：留住 9 塊 · 1 顆星：過關",
    );
  });

  it("does not explain stars for a lost run", () => {
    render({ outcome: { ...CLEARED, phase: "lost", cakes: 0 } });

    expect(host.textContent).not.toContain("顆星：");
  });

  it("separates this run's reward from what was already claimed", () => {
    render({
      coinsEarned: 40,
      reward: {
        clear: { coins: 60, state: "claimed" },
        threeStars: { coins: 40, state: "earned" },
        guestCoinsPending: 0,
      },
    });

    const rows = [...host.querySelectorAll("[data-reward]")].map(
      (row) => row.textContent,
    );
    expect(rows).toEqual(["首次通關60 代幣已領過", "首次三星40 代幣這次拿到"]);
    expect(host.textContent).not.toContain("登入");
  });

  it("tells a guest to sign in to keep the coins", () => {
    render({
      reward: {
        clear: { coins: 60, state: "guest" },
        threeStars: { coins: 40, state: "missed" },
        guestCoinsPending: 60,
      },
    });

    expect(host.textContent).toContain("登入就能領這 60 枚扭蛋代幣。");
    const rows = [...host.querySelectorAll("[data-reward]")].map(
      (row) => row.textContent,
    );
    expect(rows).toEqual(["首次通關60 代幣登入後可領", "首次三星40 代幣還沒拿到"]);
  });

  it("is fully English in the English interface", () => {
    render({
      reward: {
        clear: { coins: 60, state: "guest" },
        threeStars: { coins: 40, state: "missed" },
        guestCoinsPending: 60,
      },
      wrap: (node) => <EnglishUi>{node}</EnglishUi>,
    });

    expect(host.textContent).toContain("Cakes left: 9 of 12");
    expect(host.textContent).toContain("Sign in to keep these 60 gacha tokens!");
    expect(host.textContent).not.toMatch(/[\u4e00-\u9fff]/);
  });
});
