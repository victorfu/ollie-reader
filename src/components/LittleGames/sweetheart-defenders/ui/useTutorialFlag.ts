import { useCallback, useState } from "react";
import { readTutorialDone, writeTutorialDone } from "./tutorial";

/**
 * 「新手教學看過了沒」。跟音量、隊伍快取一樣只存在這台裝置，每個帳號（與
 * 訪客）各記各的。呼叫端（SweetheartSession）本來就以 uid 當 key 重掛，
 * 所以這裡只在掛載時讀一次。
 */
export function useTutorialFlag(uid: string | null) {
  const [done, setDone] = useState(() => readTutorialDone(uid));

  const markDone = useCallback(() => {
    writeTutorialDone(uid, true);
    setDone(true);
  }, [uid]);

  const reset = useCallback(() => {
    writeTutorialDone(uid, false);
    setDone(false);
  }, [uid]);

  return { done, markDone, reset };
}
