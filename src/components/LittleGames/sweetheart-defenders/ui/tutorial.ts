/**
 * 第一關的新手教學：步驟機與「看過了沒」的本機紀錄。
 *
 * 這裡是純邏輯，不碰 React 也不碰畫面——步驟怎麼前進全由「玩家做了什麼」
 * 決定（TutorialSignals），教學本身只提示下一步，第一波的倒數由 BattleScreen 暫停。畫面那一半在
 * useBattleTutorial.ts 與 TutorialBanner.tsx。
 */

export const TUTORIAL_STEPS = [
  "tapSlot",
  "pickCharacter",
  "startWave",
  "upgrade",
  "ultimate",
  "elements",
] as const;

export type TutorialStep = (typeof TUTORIAL_STEPS)[number];

/** 從戰鬥快照抽出來、步驟機需要知道的事。 */
export type TutorialSignals = {
  /** 有沒有點開某個塔位 */
  slotSelected: boolean;
  /** 場上有幾座塔 */
  towerCount: number;
  /** 場上最高的塔等級；沒有塔是 0 */
  maxTowerLevel: number;
  /** 第一波開始了沒（開打中，或已經打到第二波以後） */
  waveStarted: boolean;
  /**
   * 所有角色絕招充能 + 隊伍量表的總和。充能只會慢慢漲；總和突然掉下來，
   * 就是有人放了絕招（角色歸零 −1、隊伍量表 +1/3）或放了隊伍大絕招（−1）。
   */
  chargeSum: number;
};

export type TutorialState = {
  /** 目前在哪一步；null 表示沒開或已結束 */
  step: TutorialStep | null;
  /** 進入「放絕招」那一步之後看到的充能總和，用來認出「掉下來」的那一刻 */
  chargeSeen: number;
};

/** 充能總和掉超過這麼多才算放了絕招；小於任何一種放招造成的落差（2/3）。 */
const CAST_DROP = 0.3;

export function startTutorial(enabled: boolean): TutorialState {
  return { step: enabled ? "tapSlot" : null, chargeSeen: 0 };
}

export function finishTutorial(state: TutorialState): TutorialState {
  return state.step === null ? state : { ...state, step: null };
}

/**
 * 依玩家目前的狀態把教學往前推。沒有變化時回傳**同一個物件**，呼叫端可以
 * 直接拿參考比較決定要不要更新。
 *
 * 玩家可能跑在教學前面（一口氣放好塔又開打），所以一次會連跳好幾步，
 * 直到停在還沒做的那一步。
 */
export function advanceTutorial(
  state: TutorialState,
  signals: TutorialSignals,
): TutorialState {
  let step = state.step;
  let chargeSeen = state.chargeSeen;

  for (;;) {
    const next = nextStep(step, chargeSeen, signals);
    if (next === step) break;
    step = next;
    // 進入「放絕招」時才開始記充能，之前放過的不算。
    if (step === "ultimate") {
      chargeSeen = signals.chargeSum;
      break;
    }
  }

  // 停在「放絕招」時跟著充能往上記，這樣才認得出之後的「掉下來」。
  if (step === "ultimate" && state.step === "ultimate") {
    chargeSeen = signals.chargeSum;
  }

  if (step === state.step && chargeSeen === state.chargeSeen) return state;
  return { step, chargeSeen };
}

function nextStep(
  step: TutorialStep | null,
  chargeSeen: number,
  signals: TutorialSignals,
): TutorialStep | null {
  switch (step) {
    case "tapSlot":
      return signals.slotSelected || signals.towerCount > 0
        ? "pickCharacter"
        : step;
    case "pickCharacter":
      if (signals.towerCount > 0) return "startWave";
      // 面板關掉了又沒放塔：退回上一步，重新提示點塔位。
      return signals.slotSelected ? step : "tapSlot";
    case "startWave":
      if (!signals.waveStarted && !signals.towerCount) return "tapSlot";
      return signals.waveStarted ? "upgrade" : step;
    case "upgrade":
      return signals.maxTowerLevel >= 2 ? "ultimate" : step;
    case "ultimate":
      return signals.chargeSum < chargeSeen - CAST_DROP ? "elements" : step;
    default:
      // "elements" 是一張要玩家自己按「知道了」的卡，不會自動消失。
      return step;
  }
}

// === 看過了沒 ===
// 跟隊伍快取、音量一樣是裝置層級的偏好，只存 localStorage，每個帳號（與訪客）
// 各記各的。

const TUTORIAL_KEY_PREFIX = "ollie-sweetheart-defenders-tutorial-v1:";
const GUEST_KEY = "guest";
const DONE = "done";

export type TutorialStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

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
 * props 傳進 Hud、TowerPanel、UltimateBar。只有「開始」鈕會閃，而且只在
 * 沒要求減少動態時才閃。
 * （Tailwind 靠掃原始碼找 class，所以每一條都要寫成完整的字面字串。）
 */
export const TUTORIAL_HIGHLIGHT = {
  pickCharacter:
    "group-data-[tutorial-step=pickCharacter]/tutorial:ring-4 group-data-[tutorial-step=pickCharacter]/tutorial:ring-amber-400",
  startWave:
    "group-data-[tutorial-step=startWave]/tutorial:ring-4 group-data-[tutorial-step=startWave]/tutorial:ring-amber-400 motion-safe:group-data-[tutorial-step=startWave]/tutorial:animate-pulse",
  upgrade:
    "group-data-[tutorial-step=upgrade]/tutorial:ring-4 group-data-[tutorial-step=upgrade]/tutorial:ring-amber-400",
  ultimate:
    "group-data-[tutorial-step=ultimate]/tutorial:ring-4 group-data-[tutorial-step=ultimate]/tutorial:ring-amber-400",
} as const;
