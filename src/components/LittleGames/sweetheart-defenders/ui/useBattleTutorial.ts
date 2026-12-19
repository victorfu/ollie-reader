import { useCallback, useMemo, useState } from "react";
import { getCharacter } from "../data/characters";
import { getUpgradeCost } from "../engine/economy";
import type { HudSnapshot } from "./BattleScreen";
import {
  TUTORIAL_STEPS,
  advanceTutorial,
  finishTutorial,
  startTutorial,
  type TutorialSignals,
  type TutorialStep,
} from "./tutorial";

type Options = {
  /** 這一場要不要教。只看掛載當下的值：教到一半不會因為外面改了就消失。 */
  enabled: boolean;
  hud: HudSnapshot;
  selectedSlotId: string | null;
  slots: readonly { id: string }[];
  /** 教完或跳過時呼叫一次，讓外面記下「看過了」。 */
  onDone?: () => void;
};

export type BattleTutorial = {
  step: TutorialStep | null;
  /** 第幾步（1 起算），給「步驟 2 / 6」用 */
  stepNumber: number;
  stepCount: number;
  /** 地圖上要圈起來的塔位 */
  ringSlotIds: readonly string[];
  skip: () => void;
  finish: () => void;
};

/**
 * 把戰鬥快照接到教學步驟機上。
 *
 * BattleScreen 只需要呼叫這個 hook、把結果交給 TutorialBanner 與
 * TutorialSlotRings；步驟怎麼前進、要圈哪些塔位都在這裡算，不會散進戰鬥
 * 主迴圈。教學只讀狀態，不送任何指令、也不暫停遊戲。
 */
export function useBattleTutorial({
  enabled,
  hud,
  selectedSlotId,
  slots,
  onDone,
}: Options): BattleTutorial {
  const [state, setState] = useState(() => startTutorial(enabled));

  const chargeSum =
    Object.values(hud.ultimateCharge).reduce((sum, value) => sum + value, 0) +
    hud.teamCharge;
  const signals: TutorialSignals = {
    slotSelected: selectedSlotId !== null,
    towerCount: hud.towers.length,
    maxTowerLevel: hud.towers.reduce(
      (max, tower) => Math.max(max, tower.level),
      0,
    ),
    waveStarted: hud.phase !== "prep" || hud.waveNumber > 1,
    chargeSum,
  };

  // 在 render 期間推進（React 對「依 props 調整 state」的建議寫法）：
  // advanceTutorial 沒變化時回傳同一個物件，所以不會無限重繪。
  const next = advanceTutorial(state, signals);
  if (next !== state) setState(next);
  const step = next.step;

  const end = useCallback(() => {
    setState((current) => finishTutorial(current));
    onDone?.();
  }, [onDone]);

  const ringSlotIds = useMemo(() => {
    // 面板開著時重點在面板上，地圖上的圈先收起來。
    if (selectedSlotId !== null) return [];

    if (step === "tapSlot") {
      const occupied = new Set(hud.towers.map((tower) => tower.slotId));
      return slots.filter((slot) => !occupied.has(slot.id)).map((slot) => slot.id);
    }

    if (step === "upgrade") {
      // 「買得起的時候升級」：糖霜夠了才圈，不然只會引人去點一顆灰的按鈕。
      return hud.towers
        .filter((tower) => {
          const character = getCharacter(tower.characterId);
          return (
            character !== undefined &&
            tower.level < 4 &&
            hud.frosting >= getUpgradeCost(character, tower.level as 1 | 2 | 3)
          );
        })
        .map((tower) => tower.slotId);
    }

    return [];
  }, [step, selectedSlotId, slots, hud.towers, hud.frosting]);

  return {
    step,
    stepNumber: step ? TUTORIAL_STEPS.indexOf(step) + 1 : 0,
    stepCount: TUTORIAL_STEPS.length,
    ringSlotIds,
    skip: end,
    finish: end,
  };
}
