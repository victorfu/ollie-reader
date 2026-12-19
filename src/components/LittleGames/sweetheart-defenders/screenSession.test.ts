import { describe, expect, it } from "vitest";
import {
  getBattleSnapshotKey,
  getScreenSessionKey,
  readBattleSnapshot,
  readScreenSession,
  writeBattleSnapshot,
  writeScreenSession,
  type ScreenStorage,
} from "./screenSession";
import { LEVELS } from "./data/levels";
import {
  compileLevel,
  createBattle,
  stepSimulation,
} from "./engine/simulation";
import { snapshotBattle, type BattleSnapshot } from "./engine/snapshot";

function makeStorage(): ScreenStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

function makeBrokenStorage(): ScreenStorage {
  return {
    getItem: () => {
      throw new Error("storage exploded");
    },
    setItem: () => {
      throw new Error("storage exploded");
    },
    removeItem: () => {
      throw new Error("storage exploded");
    },
  };
}

const LEVEL_A = LEVELS[0].id;

describe("screenSession", () => {
  it("round-trips the level the player was on", () => {
    const storage = makeStorage();

    writeScreenSession("uid-a", LEVEL_A, storage);

    expect(readScreenSession("uid-a", storage)).toBe(LEVEL_A);
  });

  it("clears the entry when back on the title screen", () => {
    const storage = makeStorage();
    writeScreenSession("uid-a", LEVEL_A, storage);

    writeScreenSession("uid-a", null, storage);

    expect(readScreenSession("uid-a", storage)).toBeNull();
    expect(storage.data.has(getScreenSessionKey("uid-a"))).toBe(false);
  });

  it("returns null when nothing was stored", () => {
    expect(readScreenSession("uid-a", makeStorage())).toBeNull();
  });

  it("drops level ids that no longer exist", () => {
    // 改版拿掉關卡後,舊分頁殘留的 id 不能把玩家帶進不存在的關。
    const storage = makeStorage();
    storage.setItem(getScreenSessionKey("uid-a"), "removed-level");

    expect(readScreenSession("uid-a", storage)).toBeNull();
  });

  it("survives a storage that throws", () => {
    // 無痕模式等情境 sessionStorage 可能直接丟例外;遊戲照常開,只是不回復。
    const storage = makeBrokenStorage();

    expect(() => writeScreenSession("uid-a", LEVEL_A, storage)).not.toThrow();
    expect(() => writeScreenSession("uid-a", null, storage)).not.toThrow();
    expect(readScreenSession("uid-a", storage)).toBeNull();
  });

  it("treats a missing storage as empty", () => {
    expect(readScreenSession("uid-a", null)).toBeNull();
    expect(() => writeScreenSession("uid-a", LEVEL_A, null)).not.toThrow();
  });
});

it("isolates accounts and guests and ignores unowned legacy sessions", () => {
  const storage = makeStorage();
  storage.setItem("ollie-sweetheart-defenders-screen-v1", LEVEL_A);
  expect(readScreenSession("uid-a", storage)).toBeNull();
  writeScreenSession("uid-a", LEVEL_A, storage);
  expect(readScreenSession("uid-b", storage)).toBeNull();
  expect(readScreenSession(null, storage)).toBeNull();
  expect(readScreenSession("uid-a", storage)).toBe(LEVEL_A);
});

describe("battle snapshot session", () => {
  const level = compileLevel(LEVELS[0]);
  const SQUAD = ["pochacco", "shiro"];

  function makeSnapshot(): BattleSnapshot {
    const state = createBattle(level, 5);
    stepSimulation(
      state,
      level,
      [{ kind: "placeTower", slotId: level.slots[0].id, characterId: "shiro" }],
      0,
    );
    return snapshotBattle(state, level, SQUAD)!;
  }

  it("round-trips a snapshot through storage as a string", () => {
    const storage = makeStorage();
    const snapshot = makeSnapshot();

    writeBattleSnapshot("user-1", snapshot, storage);

    expect(typeof storage.data.get(getBattleSnapshotKey("user-1"))).toBe("string");
    expect(readBattleSnapshot("user-1", storage)).toEqual(snapshot);
  });

  it("keeps each account's and the guest's battle apart", () => {
    const storage = makeStorage();
    writeBattleSnapshot("user-1", makeSnapshot(), storage);

    expect(readBattleSnapshot("user-2", storage)).toBeNull();
    expect(readBattleSnapshot(null, storage)).toBeNull();
    expect(getBattleSnapshotKey(null)).not.toBe(getBattleSnapshotKey("guest"));
  });

  it("clears the snapshot when given null", () => {
    const storage = makeStorage();
    writeBattleSnapshot(null, makeSnapshot(), storage);
    writeBattleSnapshot(null, null, storage);

    expect(readBattleSnapshot(null, storage)).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it("discards and removes data that is not valid JSON", () => {
    const storage = makeStorage();
    storage.data.set(getBattleSnapshotKey(null), "{not json");

    expect(readBattleSnapshot(null, storage)).toBeNull();
    expect(storage.data.has(getBattleSnapshotKey(null))).toBe(false);
  });

  it("discards and removes a snapshot from another version", () => {
    const storage = makeStorage();
    storage.data.set(
      getBattleSnapshotKey(null),
      JSON.stringify({ ...makeSnapshot(), version: 999 }),
    );

    expect(readBattleSnapshot(null, storage)).toBeNull();
    expect(storage.data.has(getBattleSnapshotKey(null))).toBe(false);
  });

  it("discards a snapshot that no longer fits its level", () => {
    const storage = makeStorage();
    for (const patch of [
      { levelId: "removed-level" },
      { slotCount: 999 },
      { towers: [{ ...makeSnapshot().towers[0], slotId: "nowhere" }] },
    ]) {
      storage.data.set(
        getBattleSnapshotKey(null),
        JSON.stringify({ ...makeSnapshot(), ...patch }),
      );

      expect(readBattleSnapshot(null, storage), JSON.stringify(patch)).toBeNull();
      expect(storage.data.has(getBattleSnapshotKey(null))).toBe(false);
    }
  });

  it("survives storage that throws or is missing", () => {
    const broken = makeBrokenStorage();

    expect(readBattleSnapshot(null, broken)).toBeNull();
    expect(() => writeBattleSnapshot(null, makeSnapshot(), broken)).not.toThrow();
    expect(() => writeBattleSnapshot(null, null, broken)).not.toThrow();
    expect(readBattleSnapshot(null, null)).toBeNull();
    expect(() => writeBattleSnapshot(null, makeSnapshot(), null)).not.toThrow();
  });
});
