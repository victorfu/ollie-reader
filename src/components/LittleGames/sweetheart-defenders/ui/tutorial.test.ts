import { describe, expect, it } from "vitest";
import { prepHint, getTutorialKey, readTutorialDone, writeTutorialDone } from "./tutorial";

describe("first wave setup", () => {
  it("uses the actual selection even after dismissing the panel or selling the last tower", () => {
    expect(prepHint(0, false)).toBe("tapSlot");
    expect(prepHint(0, true)).toBe("pickCharacter");
    expect(prepHint(1, true)).toBe("startWave");
    expect(prepHint(1, false)).toBe("startWave");
    expect(prepHint(0, false)).toBe("tapSlot");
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
