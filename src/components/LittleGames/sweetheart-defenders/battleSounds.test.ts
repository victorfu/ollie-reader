import { describe, expect, it, vi } from "vitest";
import { STEP_MS } from "./constants";
import { CHARACTERS } from "./data/characters";
import { ARCHETYPE_BY_ELEMENT } from "./data/elements";
import { ENEMIES } from "./data/enemies";
import { LEVELS } from "./data/levels";
import {
  compileLevel,
  createBattle,
  stepSimulation,
} from "./engine/simulation";
import type { SfxId } from "./audio";
import { createBattleSoundTracker } from "./battleSounds";
import type { BattleState, LiveEnemy, TowerArchetype } from "./types";

const LEVEL = compileLevel(LEVELS[0]);

function characterOf(archetype: TowerArchetype) {
  return CHARACTERS.find(
    (pet) => ARCHETYPE_BY_ELEMENT[pet.elements[0]] === archetype,
  )!;
}

function setup() {
  const played: SfxId[] = [];
  const tracker = createBattleSoundTracker((id) => played.push(id));
  return { played, tracker };
}

function battleWith(archetype: TowerArchetype): BattleState {
  const state = createBattle(LEVEL, 1);
  state.frosting = 99_999;
  stepSimulation(
    state,
    LEVEL,
    [{ kind: "placeTower", slotId: "s1", characterId: characterOf(archetype).id }],
    0,
  );
  expect(state.towers).toHaveLength(1);
  return state;
}

function boss(uid: number): LiveEnemy {
  return {
    uid,
    kind: "pudding-king",
    hp: 700,
    maxHp: 700,
    shieldHp: 0,
    pathIndex: 0,
    distance: 0,
    remaining: 1000,
    x: 0,
    y: 0,
    slows: [],
    slowMs: 0,
    slowFactor: 0,
    stunMs: 0,
    stunImmuneMs: 0,
    noReward: false,
    summonBounty: 0,
    dotDps: 0,
    dotMs: 0,
    dotColor: "#7ac77a",
    armorShred: 0,
    nextSummonMs: 0,
    nextShieldMs: 0,
    flashMs: 0,
  };
}

describe("battle sound tracker", () => {
  it("stays quiet on the first frame it sees", () => {
    const { played, tracker } = setup();
    const state = battleWith("rapid");
    state.towers[0].recoilMs = 120;
    state.kills = 9;

    tracker.update(state);

    expect(played).toEqual([]);
  });

  it.each([
    ["rapid", "shotZap"],
    ["sniper", "shotZap"],
    ["syrup", "shotSplat"],
    ["vine", "shotSplat"],
    ["lullaby", "shotChime"],
    ["burst", "shotThump"],
    ["cannon", "shotThump"],
  ] as const)("plays the %s tower's shot family when it fires", (archetype, sfx) => {
    const { played, tracker } = setup();
    const state = battleWith(archetype);
    tracker.update(state);

    // 引擎開火時把 recoilMs 設成 120，之後每幀倒數。
    state.towers[0].recoilMs = 120;
    tracker.update(state);
    expect(played).toEqual([sfx]);

    // 後座力倒數中不是新的一發。
    state.towers[0].recoilMs = 80;
    tracker.update(state);
    state.towers[0].recoilMs = 0;
    tracker.update(state);
    expect(played).toEqual([sfx]);

    state.towers[0].recoilMs = 120;
    tracker.update(state);
    expect(played).toEqual([sfx, sfx]);
  });

  it("never makes a sound for the cheer tower", () => {
    const { played, tracker } = setup();
    const state = battleWith("cheer");
    tracker.update(state);
    state.towers[0].recoilMs = 120;
    tracker.update(state);
    expect(played).toEqual([]);
  });

  it("plays a pop when the kill count goes up", () => {
    const { played, tracker } = setup();
    const state = createBattle(LEVEL, 1);
    tracker.update(state);

    state.kills = 3;
    tracker.update(state);
    tracker.update(state);

    expect(played).toEqual(["enemyDefeated"]);
  });

  it("announces a boss when it actually walks in, once per boss", () => {
    const { played, tracker } = setup();
    const state = createBattle(LEVEL, 1);
    tracker.update(state);

    state.enemies.push(boss(1));
    tracker.update(state);
    tracker.update(state);
    expect(played).toEqual(["bossWarn"]);

    state.enemies.push(boss(2));
    tracker.update(state);
    expect(played).toEqual(["bossWarn", "bossWarn"]);

    // Boss 被打倒不是「登場」。
    state.enemies.length = 0;
    tracker.update(state);
    expect(played).toHaveLength(2);
    expect(ENEMIES["pudding-king"].boss).toBe(true);
  });

  it("does not replay shots for towers that were there before a sale", () => {
    const { played, tracker } = setup();
    const state = battleWith("rapid");
    stepSimulation(
      state,
      LEVEL,
      [{ kind: "placeTower", slotId: "s2", characterId: characterOf("cannon").id }],
      0,
    );
    state.towers[0].recoilMs = 60;
    state.towers[1].recoilMs = 60;
    tracker.update(state);

    stepSimulation(state, LEVEL, [{ kind: "sellTower", slotId: "s1" }], 0);
    expect(state.towers).toHaveLength(1);
    tracker.update(state);

    expect(played).toEqual([]);
  });

  it("hears real shots and kills from a live battle", () => {
    const { played, tracker } = setup();
    const state = battleWith("rapid");
    stepSimulation(state, LEVEL, [{ kind: "startWave" }], STEP_MS);

    for (let i = 0; i < 60 * 40 && state.kills === 0; i += 1) {
      stepSimulation(state, LEVEL, [], STEP_MS);
      tracker.update(state);
    }

    expect(played).toContain("shotZap");
    expect(played).toContain("enemyDefeated");
  });

  it("uses the real playSfx by default", () => {
    expect(() => createBattleSoundTracker().update(createBattle(LEVEL, 1))).not.toThrow();
    expect(vi.isMockFunction(createBattleSoundTracker)).toBe(false);
  });
});
