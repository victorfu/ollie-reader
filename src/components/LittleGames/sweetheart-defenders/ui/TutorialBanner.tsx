import { HEIGHT, SLOT_RADIUS, WIDTH } from "../constants";
import { T } from "../../../common/T";
import type { BattleTutorial } from "./useBattleTutorial";

// 借用開戰前還不能使用的冰糖位置，不佔用戰場或增加版面高度。
export function PrepHint({ tutorial }: { tutorial: BattleTutorial }) {
  if (!tutorial.step) return null;
  return (
    <div className="td-prep-hint">
      <span role="status">
        <T k={`defenders.tutorial.${tutorial.step}`} />
      </span>
      <button type="button" onClick={tutorial.skip}>
        <T k="defenders.tutorial.skip" />
      </button>
    </div>
  );
}

/**
 * 地圖上的提示圈：疊在畫布上、位置用邏輯座標換成百分比，所以不用量畫布。
 * 整層不吃點擊——圈的正下方就是要玩家點的塔位。
 */
export function TutorialSlotRings({
  tutorial,
  slots,
}: {
  tutorial: BattleTutorial;
  slots: readonly { id: string; x: number; y: number }[];
}) {
  if (tutorial.ringSlotIds.length === 0) return null;

  const ringed = new Set(tutorial.ringSlotIds);
  // 圈比塔位大一圈，才不會被塔位自己的外框蓋住。
  const diameter = ((SLOT_RADIUS * 2 + 20) / WIDTH) * 100;

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      {slots
        .filter((slot) => ringed.has(slot.id))
        .map((slot) => (
          <span
            key={slot.id}
            data-tutorial-ring=""
            className="absolute aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#fff0a0] shadow-[0_0_0_1px_#9f641b,0_0_10px_#ffdc52]"
            style={{
              left: `${(slot.x / WIDTH) * 100}%`,
              top: `${(slot.y / HEIGHT) * 100}%`,
              width: `${diameter}%`,
            }}
          />
        ))}
    </div>
  );
}
