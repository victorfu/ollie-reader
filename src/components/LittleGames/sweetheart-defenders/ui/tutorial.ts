// 教學只在第一波準備時提示當下可做的動作。戰鬥中不插入提示或確認。
export type TutorialStep = "tapSlot" | "pickCharacter" | "startWave";

export function prepHint(towerCount: number, slotSelected: boolean): TutorialStep {
  if (towerCount > 0) return "startWave";
  return slotSelected ? "pickCharacter" : "tapSlot";
}

// === 看過了沒 ===
// 跟隊伍快取、音量一樣是裝置層級的偏好，只存 localStorage，每個帳號（與訪客）
// 各記各的。

const TUTORIAL_KEY_PREFIX = "ollie-sweetheart-defenders-tutorial-v1:";
const GUEST_KEY = "guest";
const DONE = "done";

export type TutorialStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function getTutorialKey(uid: string | null): string {
  return `${TUTORIAL_KEY_PREFIX}${uid ?? GUEST_KEY}`;
}

export function defaultTutorialStorage(): TutorialStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readTutorialDone(
  uid: string | null,
  storage: TutorialStorage | null = defaultTutorialStorage(),
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(getTutorialKey(uid)) === DONE;
  } catch {
    return false;
  }
}

export function writeTutorialDone(
  uid: string | null,
  done: boolean,
  storage: TutorialStorage | null = defaultTutorialStorage(),
): void {
  if (!storage) return;
  try {
    if (done) storage.setItem(getTutorialKey(uid), DONE);
    else storage.removeItem(getTutorialKey(uid));
  } catch {
    // 無痕模式或容量滿了：頂多下次再教一次，不用讓遊戲中斷。
  }
}

/**
 * 教學正在講的那個控制項要加的醒目框。
 *
 * BattleScreen 的最外層帶 `group/tutorial` 與 `data-tutorial-step`，目標元件
 * 只要掛上對應的 class，就會在輪到它的那一步亮起來——不用為了教學一路把
 * props 傳進 Hud、TowerPanel、UltimateBar。所有提示都使用靜態外框。
 * （Tailwind 靠掃原始碼找 class，所以每一條都要寫成完整的字面字串。）
 */
export const TUTORIAL_HIGHLIGHT = {
  pickCharacter:
    "group-data-[tutorial-step=pickCharacter]/tutorial:ring-4 group-data-[tutorial-step=pickCharacter]/tutorial:ring-amber-400",
  startWave:
    "group-data-[tutorial-step=startWave]/tutorial:ring-4 group-data-[tutorial-step=startWave]/tutorial:ring-amber-400",
} as const;
