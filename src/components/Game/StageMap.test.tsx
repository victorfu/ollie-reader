import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StageMap } from "./StageMap";
import { LanguageProvider } from "../../contexts/LanguageContext";
import type { PlayerProgress, Stage } from "../../types/game";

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

const stage = (over: Partial<Stage>): Stage => ({
  id: "s",
  name: "關卡",
  stageNumber: 1,
  isBoss: false,
  requiredLevel: 1,
  rewardExp: 50,
  questionCount: 5,
  ...over,
});

const STAGES: Stage[] = [
  stage({ id: "s1", name: "已通關", stageNumber: 1 }),
  stage({ id: "s2", name: "已通關自訂", stageNumber: 2, rewardCoins: 3 }),
  stage({ id: "s3", name: "進行中", stageNumber: 3 }),
];

const progress = { level: 1, currentStageIndex: 2 } as PlayerProgress;

function renderMap(
  over: Partial<{
    coinMultiplier: number;
    isBusy: boolean;
    onSelectStage: (index: number) => void;
  }> = {},
) {
  act(() =>
    root.render(
      <LanguageProvider>
        <StageMap
          stages={STAGES}
          progress={progress}
          isStageCompleted={(index) => index < 2}
          isStagePlayable={(index) => index <= 2}
          coinMultiplier={over.coinMultiplier ?? 1}
          isBusy={over.isBusy ?? false}
          onSelectStage={over.onSelectStage ?? vi.fn()}
          onBack={vi.fn()}
        />
      </LanguageProvider>,
    ),
  );
}

const stageButton = (name: string) => {
  const button = [...container.querySelectorAll("button")].find((b) =>
    b.textContent?.includes(name),
  );
  if (!button) throw new Error(`missing stage ${name}`);
  return button;
};

describe("StageMap token preview", () => {
  it("shows the full clear reward on a stage not cleared yet", () => {
    renderMap();
    expect(stageButton("進行中").textContent).toContain("+20 代幣");
    expect(stageButton("進行中").textContent).not.toContain("重玩");
  });

  it("shows the reduced replay reward on cleared stages", () => {
    renderMap();
    expect(stageButton("已通關").textContent).toContain("重玩 +5 代幣");
    // 25% 無條件捨去後不足 1 → 至少 1
    expect(stageButton("已通關自訂").textContent).toContain("重玩 +1 代幣");
  });

  it("applies the English multiplier to the replay reward too", () => {
    renderMap({ coinMultiplier: 2 });
    expect(stageButton("已通關").textContent).toContain("重玩 +10 代幣");
    expect(stageButton("進行中").textContent).toContain("+40 代幣");
  });
});

describe("StageMap while a stage is being prepared", () => {
  it("disables every stage and says it is loading", () => {
    const onSelectStage = vi.fn();
    renderMap({ isBusy: true, onSelectStage });

    const button = stageButton("進行中");
    expect(button.disabled).toBe(true);
    act(() => button.click());
    expect(onSelectStage).not.toHaveBeenCalled();
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      "載入遊戲中",
    );
  });

  it("lets a stage be picked when idle", () => {
    const onSelectStage = vi.fn();
    renderMap({ onSelectStage });
    act(() => stageButton("進行中").click());
    expect(onSelectStage).toHaveBeenCalledWith(2);
    expect(container.querySelector('[role="status"]')).toBeNull();
  });
});
