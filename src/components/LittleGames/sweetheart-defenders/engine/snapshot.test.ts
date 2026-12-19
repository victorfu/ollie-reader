import { describe, expect, it } from "vitest";
import {
  BATTLE_SNAPSHOT_VERSION,
  parseBattleSnapshot,
  restoreBattle,
  snapshotBattle,
  type BattleSnapshot,
} from "./snapshot";
import {
  compileLevel,
  createBattle,
  stepSimulation,
  type CompiledLevel,
} from "./simulation";
import { botCommands, createBotMemory, type BotMemory } from "./testBot";
import { LEVELS } from "../data/levels";
import { MAX_CAKES, STEP_MS } from "../constants";
import type { BattleState } from "../types";

/**
 * 戰鬥快照：在每一波開打前把「接著打需要的東西」存下來，整頁重新載入後從
 * 那一波的準備階段接回去。
 *
 * 模擬是確定性的（同樣的狀態 + 同樣的指令 = 同樣的結果，亂數狀態也存在
 * BattleState 上），所以這裡可以直接驗證最強的性質：存檔 → JSON → 還原 →
 * 接著打，結果跟一口氣打完**完全一樣**。
 */

// 帶一隻催眠（暈眩要擲骰子）才測得到亂數狀態有沒有接上。
const SQUAD = ["my-sweet-piano", "minna-no-tabo", "shiro", "chococat", "pochacco"];
const LEVEL = compileLevel(LEVELS[1]);
const MAX_STEPS = (20 * 60 * 1000) / STEP_MS;

type Resume = { atWave: number };

/**
 * 用機器人把一關打完。給了 resume 就在那一波的準備階段開始時存檔、經過 JSON
 * 字串、還原成一份全新的 BattleState 再接著打——等於中途重新載入一次。
 */
function play(level: CompiledLevel, resume?: Resume) {
  let state = createBattle(level, 7);
  const memory: BotMemory = createBotMemory();
  let lastPhase = state.phase;
  let resumed = false;
  let taken: BattleSnapshot | null = null;

  for (let step = 0; step < MAX_STEPS; step += 1) {
    if (
      resume &&
      !resumed &&
      state.phase === "prep" &&
      state.waveIndex === resume.atWave &&
      (lastPhase !== "prep" || resume.atWave === 0)
    ) {
      taken = snapshotBattle(state, level, SQUAD);
      const reloaded = parseBattleSnapshot(JSON.parse(JSON.stringify(taken)));
      const restored = restoreBattle(reloaded!, level);
      if (!restored) throw new Error("快照還原失敗");
      state = restored;
      resumed = true;
    }
    lastPhase = state.phase;

    stepSimulation(
      state,
      level,
      botCommands(state, level, SQUAD, memory, { useUltimates: true }),
      STEP_MS,
    );
    if (state.phase === "cleared" || state.phase === "lost") break;
  }

  return { state, resumed, taken };
}

/** 決定勝負與星數的東西，加上足以看出「中途有沒有走歪」的細節。 */
function outcomeOf(state: BattleState) {
  return {
    phase: state.phase,
    waveIndex: state.waveIndex,
    cakes: state.cakes,
    kills: state.kills,
    leaked: state.leaked,
    frosting: state.frosting,
    timeMs: state.timeMs,
    rngState: state.rngState,
    teamCharge: state.teamCharge,
    ultimateCharge: state.ultimateCharge,
    towers: state.towers.map((tower) => ({
      slotId: tower.slotId,
      characterId: tower.characterId,
      level: tower.level,
      spec: tower.spec,
      targeting: tower.targeting,
      paid: tower.paid,
      totalDamage: tower.totalDamage,
    })),
  };
}

function prepState(waves = 3) {
  const state = createBattle(LEVEL, 7);
  const memory = createBotMemory();
  for (let step = 0; step < MAX_STEPS; step += 1) {
    stepSimulation(
      state,
      LEVEL,
      botCommands(state, LEVEL, SQUAD, memory, { useUltimates: true }),
      STEP_MS,
    );
    if (state.phase === "prep" && state.waveIndex === waves) break;
  }
  expect(state.phase).toBe("prep");
  expect(state.waveIndex).toBe(waves);
  return state;
}

describe("battle snapshot round trip", () => {
  const uninterrupted = play(LEVEL);

  it("plays out identically after being saved and restored at a wave boundary", () => {
    expect(uninterrupted.state.phase).toBe("cleared");
    // 亂數真的有被用到，不然這條測試驗不到 rngState。
    expect(uninterrupted.state.rngState).not.toBe(7);

    for (const atWave of [0, 1, 4, 9]) {
      const interrupted = play(LEVEL, { atWave });

      expect(interrupted.resumed, `第 ${atWave + 1} 波沒有存到檔`).toBe(true);
      expect(outcomeOf(interrupted.state), `從第 ${atWave + 1} 波接回去`).toEqual(
        outcomeOf(uninterrupted.state),
      );
    }
  });

  it("records what is needed to resume, and nothing that is only on screen", () => {
    const state = prepState();
    state.towers[0].targeting = "strongest";
    const snapshot = snapshotBattle(state, LEVEL, SQUAD)!;

    expect(snapshot.version).toBe(BATTLE_SNAPSHOT_VERSION);
    expect(snapshot.levelId).toBe(LEVEL.spec.id);
    expect(snapshot.squadIds).toEqual(SQUAD);
    expect(snapshot.waveIndex).toBe(3);
    expect(snapshot.frosting).toBe(state.frosting);
    expect(snapshot.cakes).toBe(state.cakes);
    expect(snapshot.kills).toBe(state.kills);
    expect(snapshot.rngState).toBe(state.rngState);
    expect(snapshot.ultimateCharge).toEqual(state.ultimateCharge);
    expect(snapshot.towers).toHaveLength(state.towers.length);
    expect(snapshot.towers[0]).toMatchObject({
      slotId: state.towers[0].slotId,
      characterId: state.towers[0].characterId,
      level: state.towers[0].level,
      spec: state.towers[0].spec,
      targeting: "strongest",
      paid: state.towers[0].paid,
    });
    expect(snapshot).not.toHaveProperty("effects");
    expect(snapshot).not.toHaveProperty("projectiles");
    // 存進 sessionStorage 的是字串，所以整份必須是純 JSON。
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
  });

  it("restores into the prep phase of the saved wave with an empty field", () => {
    const state = prepState();
    const restored = restoreBattle(snapshotBattle(state, LEVEL, SQUAD)!, LEVEL)!;

    expect(restored.phase).toBe("prep");
    expect(restored.waveIndex).toBe(3);
    expect(restored.prepMs).toBe(state.prepMs);
    expect(restored.enemies).toEqual([]);
    expect(restored.spawnQueue).toEqual([]);
    expect(restored.effects).toEqual([]);
    expect(restored.frosting).toBe(state.frosting);
    expect(restored.cakes).toBe(state.cakes);
    expect(restored.towers.map((tower) => tower.slotId)).toEqual(
      state.towers.map((tower) => tower.slotId),
    );
    // 還原出來的是一份新的狀態，不是共用同一個物件。
    expect(restored.towers[0]).not.toBe(state.towers[0]);
  });

  it("only takes a snapshot between waves", () => {
    const state = prepState();
    stepSimulation(state, LEVEL, [{ kind: "startWave" }], STEP_MS);
    expect(state.phase).toBe("wave");

    expect(snapshotBattle(state, LEVEL, SQUAD)).toBeNull();

    state.phase = "cleared";
    expect(snapshotBattle(state, LEVEL, SQUAD)).toBeNull();
    state.phase = "lost";
    expect(snapshotBattle(state, LEVEL, SQUAD)).toBeNull();
  });
});

describe("parseBattleSnapshot", () => {
  const valid = () =>
    JSON.parse(
      JSON.stringify(snapshotBattle(prepState(), LEVEL, SQUAD)),
    ) as Record<string, unknown>;

  it("accepts what snapshotBattle wrote", () => {
    expect(parseBattleSnapshot(valid())).toEqual(valid());
  });

  it("discards anything that is not a snapshot object", () => {
    for (const raw of [null, undefined, 5, "x", [], {}, { version: 1 }]) {
      expect(parseBattleSnapshot(raw)).toBeNull();
    }
  });

  it("discards a snapshot written by another version", () => {
    expect(
      parseBattleSnapshot({ ...valid(), version: BATTLE_SNAPSHOT_VERSION + 1 }),
    ).toBeNull();
    expect(parseBattleSnapshot({ ...valid(), version: 0 })).toBeNull();
  });

  it("discards a snapshot with a damaged field", () => {
    const tower = (valid().towers as Record<string, unknown>[])[0];
    const broken: Record<string, unknown>[] = [
      { frosting: "lots" },
      { frosting: -1 },
      { frosting: null },
      { cakes: 0 },
      { cakes: MAX_CAKES + 1 },
      { cakes: 1.5 },
      { maxCakes: 99 },
      { waveIndex: -1 },
      { waveIndex: 1.5 },
      { speed: 3 },
      { rngState: "seed" },
      { rngState: 0.5 },
      { timeMs: Number.NaN },
      { squadIds: [] },
      { squadIds: ["a", "a"] },
      { squadIds: "pochacco" },
      { squadIds: ["a", "b", "c", "d", "e", "f"] },
      { towers: "none" },
      { towers: [{ ...tower, level: 5 }] },
      { towers: [{ ...tower, level: 2, spec: "a" }] },
      { towers: [{ ...tower, level: 4, spec: null }] },
      { towers: [{ ...tower, targeting: "nearest" }] },
      { towers: [{ ...tower, paid: -5 }] },
      { towers: [{ ...tower, slotId: 3 }] },
      { towers: [tower, tower] },
      { ultimateCharge: { pochacco: 2 } },
      { ultimateCharge: [] },
      { teamCharge: 1.5 },
      { zoneTimers: [Number.NaN] },
    ];

    for (const patch of broken) {
      expect(
        parseBattleSnapshot({ ...valid(), ...patch }),
        JSON.stringify(patch).slice(0, 80),
      ).toBeNull();
    }
  });
});

describe("restoreBattle", () => {
  const snapshot = () => snapshotBattle(prepState(), LEVEL, SQUAD)!;

  it("refuses a snapshot taken on a different level", () => {
    expect(restoreBattle(snapshot(), compileLevel(LEVELS[2]))).toBeNull();
  });

  it("refuses a snapshot whose level has been redrawn since", () => {
    expect(
      restoreBattle({ ...snapshot(), slotCount: LEVEL.slots.length + 1 }, LEVEL),
    ).toBeNull();
    expect(
      restoreBattle(
        { ...snapshot(), waveCount: LEVEL.spec.waves.length + 1 },
        LEVEL,
      ),
    ).toBeNull();
    expect(restoreBattle({ ...snapshot(), waveIndex: 99 }, LEVEL)).toBeNull();
    expect(restoreBattle({ ...snapshot(), zoneTimers: [1, 2, 3, 4, 5, 6] }, LEVEL)).toBeNull();
  });

  it("refuses towers that could not have been placed", () => {
    const base = snapshot();
    const tower = base.towers[0];

    for (const towers of [
      [{ ...tower, slotId: "nowhere" }],
      [{ ...tower, characterId: "nobody" }],
      // 不在這一場隊伍裡的角色。
      [{ ...tower, characterId: "hello-kitty" }],
    ]) {
      expect(restoreBattle({ ...base, towers }, LEVEL)).toBeNull();
    }
  });

  it("refuses a squad with a character that does not exist", () => {
    expect(
      restoreBattle({ ...snapshot(), squadIds: ["nobody"], towers: [] }, LEVEL),
    ).toBeNull();
  });
});
