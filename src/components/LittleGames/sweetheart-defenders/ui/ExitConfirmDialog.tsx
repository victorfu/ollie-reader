import { useEffect, useId } from "react";
import { T } from "../../../common/T";
import { useFocusTrap } from "./useFocusTrap";

type Props = {
  /** 留下來繼續打 */
  onStay: () => void;
  /** 確定離開，這一場作廢 */
  onLeave: () => void;
};

/**
 * 戰鬥中按返回鍵時的確認。
 *
 * 返回鍵就在左上角，小孩很容易誤觸，以前一按整場直接沒了。主要按鈕是
 * 「繼續玩」——誤觸的人不用讀字，按最顯眼的那顆就回得去。顯示期間模擬是
 * 停住的（BattleScreen 負責），怪不會趁機偷蛋糕。
 */
export function ExitConfirmDialog({ onStay, onLeave }: Props) {
  const titleId = useId();
  const detailId = useId();
  const dialogRef = useFocusTrap<HTMLDivElement>();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onStay();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onStay]);

  return (
    // z-40：跟結算視窗同一層，蓋住工具列 header（z-30）。
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/25 p-4 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={detailId}
        tabIndex={-1}
        className="w-full max-w-sm rounded-[16px] border border-black/5 bg-white/95 p-6 text-center shadow-2xl backdrop-blur-2xl focus:outline-none"
      >
        <h2
          id={titleId}
          className="text-xl font-semibold tracking-tight text-slate-900"
        >
          <T k="defenders.exit.title" />
        </h2>
        <p id={detailId} className="mt-1 text-sm text-slate-500">
          <T k="defenders.exit.detail" />
        </p>

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            autoFocus
            onClick={onStay}
            className="min-h-11 rounded-[10px] bg-[#ff6f9f] px-4 text-sm font-semibold text-white shadow-sm transition hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff6f9f] focus-visible:ring-offset-2 active:scale-[0.99]"
          >
            <T k="defenders.exit.stay" />
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="min-h-11 rounded-[10px] border border-black/5 bg-white px-4 text-sm font-medium text-slate-600 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff6f9f]"
          >
            <T k="defenders.exit.leave" />
          </button>
        </div>
      </div>
    </div>
  );
}
