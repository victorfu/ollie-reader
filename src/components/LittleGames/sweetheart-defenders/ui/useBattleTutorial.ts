import { useCallback, useEffect, useRef, useState } from "react";
import type { HudSnapshot } from "./BattleScreen";
import { prepHint } from "./tutorial";

type Options = {
  enabled: boolean;
  hud: HudSnapshot;
  selectedSlotId: string | null;
  slots: readonly { id: string }[];
  onDone?: () => void;
};

export function useBattleTutorial({ enabled, hud, selectedSlotId, slots, onDone }: Options) {
  const [started] = useState(enabled);
  const [skipped, setSkipped] = useState(false);
  const reported = useRef(false);
  const preparing = hud.waveNumber === 1 && hud.phase === "prep";
  const step = started && !skipped && preparing ? prepHint(hud.towers.length, selectedSlotId !== null) : null;

  // 開波、跳過或接續戰鬥都只記錄一次，避免下一波再次提示。
  useEffect(() => {
    if (!started || step || reported.current) return;
    reported.current = true;
    onDone?.();
  }, [started, step, onDone]);

  const skip = useCallback(() => setSkipped(true), []);
  return { step, skip, ringSlotIds: step === "tapSlot" ? slots.slice(0, 2).map((slot) => slot.id) : [] };
}

export type BattleTutorial = ReturnType<typeof useBattleTutorial>;
