import { useEffect, useId, useState } from "react";
import { Smartphone } from "lucide-react";
import { T } from "../../../common/T";
import { isCrampedPortrait } from "./portrait";
import { useFocusTrap } from "./useFocusTrap";

/** 這個分頁已經按過「直接玩」。重試會重掛戰鬥畫面，不要每一場都再問。 */
export const ROTATE_DISMISSED_KEY = "ollie-sweetheart-defenders-rotate-dismissed";

function readDismissed(): boolean {
  try {
    return window.sessionStorage.getItem(ROTATE_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberDismissed(): void {
  try {
    window.sessionStorage.setItem(ROTATE_DISMISSED_KEY, "1");
  } catch {
    // 無痕模式：這一場照樣放行，只是下一場會再問一次。
  }
}

type Props = {
  /** 畫布目前的縮放倍率（BattleScreen 量出來的），0 表示還沒量 */
  scale: number;
};

/**
 * 手機直放時請玩家把裝置轉橫。
 *
 * 戰場是 16:9 的，直放的手機上整張圖縮到不到三成，塔位只剩十幾 px，根本點
 * 不準。轉橫就好了，所以先講；但不強迫——「直接玩」一按就讓開。裝置轉過去
 * 之後畫布變大，提示會自己消失。
 */
export function RotateNotice({ scale }: Props) {
  const [dismissed, setDismissed] = useState(readDismissed);

  const cramped = isCrampedPortrait({
    scale,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  });

  if (dismissed || !cramped) return null;

  return (
    <RotateDialog
      onDismiss={() => {
        rememberDismissed();
        setDismissed(true);
      }}
    />
  );
}

function RotateDialog({ onDismiss }: { onDismiss: () => void }) {
  const titleId = useId();
  const detailId = useId();
  const dialogRef = useFocusTrap<HTMLDivElement>();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onDismiss]);

  return (
    // z-40：跟結算、離開確認同一層，蓋住 HUD（z-30）。
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/25 p-4 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={detailId}
        tabIndex={-1}
        className="w-full max-w-xs rounded-[16px] border border-black/5 bg-white/95 p-6 text-center shadow-2xl backdrop-blur-2xl focus:outline-none"
      >
        <p className="flex justify-center text-[#ff6f9f]" aria-hidden="true">
          <Smartphone
            size={44}
            strokeWidth={1.5}
            className="rotate-90 motion-safe:animate-pulse"
          />
        </p>
        <h2
          id={titleId}
          className="mt-2 text-xl font-semibold tracking-tight text-slate-900"
        >
          <T k="defenders.rotate.title" />
        </h2>
        <p id={detailId} className="mt-1 text-sm text-slate-500">
          <T k="defenders.rotate.detail" />
        </p>
        <button
          type="button"
          onClick={onDismiss}
          className="mt-5 min-h-11 w-full rounded-[10px] border border-black/5 bg-white px-4 text-sm font-medium text-slate-600 shadow-sm transition hover:bg-slate-50"
        >
          <T k="defenders.rotate.dismiss" />
        </button>
      </div>
    </div>
  );
}
