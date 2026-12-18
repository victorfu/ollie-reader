import { useEffect } from "react";

const TICK_MS = 1000;

/**
 * 單字大冒險的每題倒數：每秒呼叫一次 onTick。
 * 分頁被切到背景（切 App、鎖屏）時暫停，回來再接著數 —
 * 不然小朋友離開一下回來就被扣一條命。
 * paused=true（已作答）時完全不跑。onTick 請保持穩定（useCallback），
 * 否則每次 render 都會重設計時。
 */
export function useAdventureTimer(paused: boolean, onTick: () => void): void {
  useEffect(() => {
    if (paused) return;

    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (timer === null) return;
      clearInterval(timer);
      timer = null;
    };
    const start = () => {
      if (timer !== null || document.hidden) return;
      timer = setInterval(onTick, TICK_MS);
    };
    const handleVisibilityChange = () => {
      if (document.hidden) stop();
      else start();
    };

    start();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [paused, onTick]);
}
