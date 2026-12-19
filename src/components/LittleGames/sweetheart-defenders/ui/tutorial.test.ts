import { describe, expect, it } from "vitest";
import {
  TUTORIAL_STEPS,
  advanceTutorial,
  finishTutorial,
  getTutorialKey,
  readTutorialDone,
  startTutorial,
  writeTutorialDone,
  type TutorialSignals,
  type TutorialState,
} from "./tutorial";

const IDLE: TutorialSignals = {
  slotSelected: false,
  towerCount: 0,
  maxTowerLevel: 0,
  waveStarted: false,
  chargeSum: 0,
};

function run(state: TutorialState, ...signals: Partial<TutorialSignals>[]) {
  let current = state;
  let merged = IDLE;
  for (const patch of signals) {
    merged = { ...merged, ...patch };
    current = advanceTutorial(current, merged);
  }
  return current;
}

describe("tutorial step machine", () => {
  it("starts on the first step only when enabled", () => {
    expect(startTutorial(true).step).toBe("tapSlot");
    expect(startTutorial(false).step).toBeNull();
    expect(TUTORIAL_STEPS).toEqual([
      "tapSlot",
      "pickCharacter",
      "startWave",
      "upgrade",
      "ultimate",
      "elements",
    ]);
  });

  it("stays put, as the same object, while the player has done nothing", () => {
    const state = startTutorial(true);
    expect(advanceTutorial(state, IDLE)).toBe(state);
  });

  it("asks for a new tower after selling the only friend before starting", () => {
    const ready = run(startTutorial(true), { towerCount: 1 });
    expect(advanceTutorial(ready, IDLE).step).toBe("tapSlot");
  });

  it("never advances once it is off", () => {
    const off = startTutorial(false);
    expect(
      advanceTutorial(off, { ...IDLE, slotSelected: true, towerCount: 3 }),
    ).toBe(off);
  });

  it("walks through each step as the player performs the action", () => {
    let state = startTutorial(true);

    state = run(state, { slotSelected: true });
    expect(state.step).toBe("pickCharacter");

    state = advanceTutorial(state, { ...IDLE, towerCount: 1 });
    expect(state.step).toBe("startWave");

    state = advanceTutorial(state, { ...IDLE, towerCount: 1, waveStarted: true });
    expect(state.step).toBe("upgrade");

    const upgraded: TutorialSignals = {
      ...IDLE,
      towerCount: 1,
      waveStarted: true,
      maxTowerLevel: 2,
      chargeSum: 0.4,
    };
    state = advanceTutorial(state, upgraded);
    expect(state.step).toBe("ultimate");

    // 充能慢慢漲不算放招。
    state = advanceTutorial(state, { ...upgraded, chargeSum: 1 });
    expect(state.step).toBe("ultimate");

    // 放了絕招：角色充能歸零（-1）、隊伍量表漲一格（+1/3）。
    state = advanceTutorial(state, { ...upgraded, chargeSum: 1 / 3 });
    expect(state.step).toBe("elements");
  });

  it("goes back to the slot step when the panel is closed without placing", () => {
    const state = run(startTutorial(true), { slotSelected: true }, {
      slotSelected: false,
    });
    expect(state.step).toBe("tapSlot");
  });

  it("catches up when the player is ahead of the tutorial", () => {
    const state = advanceTutorial(startTutorial(true), {
      ...IDLE,
      towerCount: 2,
      waveStarted: true,
    });
    expect(state.step).toBe("upgrade");
  });

  it("does not count ultimates cast before the ultimate step", () => {
    const state = advanceTutorial(startTutorial(true), {
      ...IDLE,
      towerCount: 1,
      waveStarted: true,
      maxTowerLevel: 2,
      chargeSum: 0.2,
    });
    expect(state.step).toBe("ultimate");
  });

  it("keeps the element card until the player dismisses it", () => {
    const elements: TutorialState = { step: "elements", chargeSeen: 0 };
    expect(
      advanceTutorial(elements, {
        slotSelected: true,
        towerCount: 5,
        maxTowerLevel: 4,
        waveStarted: true,
        chargeSum: 3,
      }),
    ).toBe(elements);
    expect(finishTutorial(elements).step).toBeNull();
  });
});

describe("tutorial completion storage", () => {
  function memoryStorage() {
    const data = new Map<string, string>();
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    };
  }

  it("remembers completion per account and for guests separately", () => {
    const storage = memoryStorage();
    expect(readTutorialDone("uid-a", storage)).toBe(false);

    writeTutorialDone("uid-a", true, storage);
    expect(readTutorialDone("uid-a", storage)).toBe(true);
    expect(readTutorialDone("uid-b", storage)).toBe(false);
    expect(readTutorialDone(null, storage)).toBe(false);
    expect(getTutorialKey(null)).not.toBe(getTutorialKey("uid-a"));
  });

  it("can be reset to replay the tutorial", () => {
    const storage = memoryStorage();
    writeTutorialDone(null, true, storage);
    writeTutorialDone(null, false, storage);
    expect(readTutorialDone(null, storage)).toBe(false);
  });

  it("treats unavailable storage as not done and never throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readTutorialDone("uid-a", broken)).toBe(false);
    expect(() => writeTutorialDone("uid-a", true, broken)).not.toThrow();
    expect(readTutorialDone("uid-a", null)).toBe(false);
  });
});
