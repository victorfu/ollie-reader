import { describe, expect, it } from "vitest";
import {
  compileLevel,
  createBattle,
  setTowerTargeting,
  stepSimulation,
} from "./simulation";
import {
  DEFAULT_TARGETING_MODE,
  TARGETING_MODES,
  canHitFlying,
  findTarget,
  nextTargetingMode,
  targetingModesFor,
  usesTargeting,
} from "./targeting";
import { CHARACTERS, getCharacter } from "../data/characters";
import { ARCHETYPE_BY_ELEMENT } from "../data/elements";
import { STEP_MS } from "../constants";
import type { EnemyKind, LevelSpec, LiveEnemy } from "../types";

function enemy(overrides: Partial<LiveEnemy> & { uid: number }): LiveEnemy {
  return {
    kind: "gumdrop",
    hp: 40,
    maxHp: 40,
    shieldHp: 0,
    pathIndex: 0,
    distance: 0,
    remaining: 500,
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
    dotColor: "#fff",
    armorShred: 0,
    nextSummonMs: 0,
    nextShieldMs: 0,
    flashMs: 0,
    ...overrides,
  };
}

const ORIGIN = { x: 0, y: 0 };

describe("findTarget", () => {
  const crowd = [
    enemy({ uid: 1, hp: 30, remaining: 300 }),
    enemy({ uid: 2, hp: 200, remaining: 400, kind: "chocolate" }),
    enemy({ uid: 3, hp: 12, remaining: 450 }),
    enemy({ uid: 4, hp: 55, remaining: 350, kind: "frosting-ghost" }),
    // 射程外：不管哪個模式都不能選牠。
    enemy({ uid: 5, hp: 9999, remaining: 1, x: 900, kind: "frosting-ghost" }),
    enemy({ uid: 6, hp: 1, remaining: 2, x: 900 }),
  ];

  it("defaults to the enemy closest to the cakes", () => {
    expect(DEFAULT_TARGETING_MODE).toBe("first");
    expect(findTarget(ORIGIN, 100, crowd)?.uid).toBe(1);
    expect(findTarget(ORIGIN, 100, crowd, "first")?.uid).toBe(1);
  });

  it("strongest picks the most hit points left, shield included", () => {
    expect(findTarget(ORIGIN, 100, crowd, "strongest")?.uid).toBe(2);

    const shielded = [
      enemy({ uid: 1, hp: 100, remaining: 300 }),
      enemy({ uid: 2, hp: 60, shieldHp: 80, remaining: 400 }),
    ];
    expect(findTarget(ORIGIN, 100, shielded, "strongest")?.uid).toBe(2);
  });

  it("weakest picks the fewest hit points left, shield included", () => {
    expect(findTarget(ORIGIN, 100, crowd, "weakest")?.uid).toBe(3);

    const shielded = [
      enemy({ uid: 1, hp: 50, remaining: 300 }),
      enemy({ uid: 2, hp: 20, shieldHp: 80, remaining: 400 }),
    ];
    expect(findTarget(ORIGIN, 100, shielded, "weakest")?.uid).toBe(1);
  });

  it("flying picks the flyer closest to the cakes ahead of anything on foot", () => {
    expect(findTarget(ORIGIN, 100, crowd, "flying")?.uid).toBe(4);

    const twoFlyers = [
      enemy({ uid: 1, remaining: 100 }),
      enemy({ uid: 2, remaining: 300, kind: "frosting-ghost" }),
      enemy({ uid: 3, remaining: 200, kind: "frosting-ghost" }),
    ];
    expect(findTarget(ORIGIN, 100, twoFlyers, "flying")?.uid).toBe(3);
  });

  it("flying falls back to the closest enemy when nothing is in the air", () => {
    const grounded = crowd.filter((each) => each.kind !== "frosting-ghost");
    expect(findTarget(ORIGIN, 100, grounded, "flying")?.uid).toBe(1);
  });

  it("breaks ties towards the enemy closest to the cakes", () => {
    const tied = [
      enemy({ uid: 1, hp: 50, remaining: 400 }),
      enemy({ uid: 2, hp: 50, remaining: 200 }),
      enemy({ uid: 3, hp: 50, remaining: 300 }),
    ];
    expect(findTarget(ORIGIN, 100, tied, "strongest")?.uid).toBe(2);
    expect(findTarget(ORIGIN, 100, tied, "weakest")?.uid).toBe(2);
  });

  it.each(TARGETING_MODES)(
    "%s never picks a flyer for a tower that cannot hit the air",
    (mode) => {
      const picked = findTarget(ORIGIN, 100, crowd, mode, false);
      expect(picked).not.toBeNull();
      expect(picked!.kind).not.toBe("frosting-ghost");

      // 天上有怪、地上沒有：寧可不開火，也不能打到飛的。
      const onlyFlyers = [enemy({ uid: 1, kind: "frosting-ghost" })];
      expect(findTarget(ORIGIN, 100, onlyFlyers, mode, false)).toBeNull();
    },
  );

  it.each(TARGETING_MODES)("%s returns null when nothing is in range", (mode) => {
    expect(findTarget(ORIGIN, 100, [], mode)).toBeNull();
    expect(findTarget(ORIGIN, 100, [crowd[4]], mode)).toBeNull();
  });
});

describe("targeting mode helpers", () => {
  it("cycles through every mode and wraps around", () => {
    let mode = DEFAULT_TARGETING_MODE;
    const seen = [mode];
    for (let i = 1; i < TARGETING_MODES.length; i += 1) {
      mode = nextTargetingMode(mode);
      seen.push(mode);
    }

    expect(new Set(seen).size).toBe(TARGETING_MODES.length);
    expect(nextTargetingMode(mode)).toBe(DEFAULT_TARGETING_MODE);
  });

  it("keeps the heavy cannon on the ground", () => {
    // 重砲的弱點：傷害最高、能破甲，但打不到會飛的。
    expect(canHitFlying("cannon")).toBe(false);
    for (const archetype of [
      "rapid",
      "syrup",
      "vine",
      "sniper",
      "lullaby",
      "burst",
    ] as const) {
      expect(canHitFlying(archetype)).toBe(true);
    }
  });

  it("does not offer 'flying first' to a tower that cannot hit flyers", () => {
    expect(targetingModesFor("sniper")).toEqual(TARGETING_MODES);
    expect(targetingModesFor("cannon")).toEqual([
      "first",
      "strongest",
      "weakest",
    ]);
    expect(nextTargetingMode("weakest", "cannon")).toBe("first");
    expect(nextTargetingMode("weakest", "sniper")).toBe("flying");
    // 存檔裡萬一留著不適用的模式，按一下要回到第一個而不是卡住。
    expect(nextTargetingMode("flying", "cannon")).toBe("first");
  });

  it("only offers a choice to towers that pick a single target", () => {
    // 應援不攻擊；藤蔓打的是腳邊整圈，沒有「先打誰」可言。
    expect(usesTargeting("cheer")).toBe(false);
    expect(usesTargeting("vine")).toBe(false);
    for (const archetype of [
      "rapid",
      "syrup",
      "sniper",
      "lullaby",
      "burst",
      "cannon",
    ] as const) {
      expect(usesTargeting(archetype)).toBe(true);
    }
  });
});

describe("per-tower targeting in the simulation", () => {
  const SHIRO = getCharacter("shiro")!;

  function makeLevel(kinds: EnemyKind[], overrides: Partial<LevelSpec> = {}) {
    return compileLevel({
      id: "targeting-test",
      nameZh: "目標測試",
      paths: [
        [
          { x: -60, y: 300 },
          { x: 1240, y: 300 },
        ],
      ],
      slotPlan: { count: 2 },
      waves: [
        {
          groups: kinds.map((kind, index) => ({
            kind,
            count: 1,
            gapMs: 0,
            delayMs: index * 3000,
          })),
          bonus: 0,
        },
      ],
      startingFrosting: 10_000,
      theme: {
        floor: "#fff",
        floorEdge: "#eee",
        path: "#ddd",
        pathEdge: "#ccc",
        accent: "#f0f",
      },
      coinReward: { clear: 10, threeStars: 5 },
      ...overrides,
    });
  }

  /** 放一座狙擊（整條路都在射程內），跑到牠開第一槍，回傳被打的那隻。 */
  function firstVictim(mode: (typeof TARGETING_MODES)[number] | null) {
    // 先出來的軟糖走在最前面；巧克力血最多；最後出來的棉花糖血最少。
    const level = makeLevel(["gumdrop", "chocolate", "marshmallow"]);
    const state = createBattle(level, 1);
    const slotId = level.slots[0].id;

    stepSimulation(
      state,
      level,
      [{ kind: "placeTower", slotId, characterId: SHIRO.id }],
      0,
    );
    if (mode) {
      stepSimulation(
        state,
        level,
        [{ kind: "setTargeting", slotId, mode }],
        0,
      );
    }
    // 讓第一槍等到三隻都進場之後才開。
    state.towers[0].cooldownMs = 8000;
    stepSimulation(state, level, [{ kind: "startWave" }], STEP_MS);

    for (let step = 0; step < 2000; step += 1) {
      stepSimulation(state, level, [], STEP_MS);
      const hurt = state.enemies.find((each) => each.hp < each.maxHp);
      if (hurt) return hurt.kind;
    }
    throw new Error("塔一直沒有開火");
  }

  it("places every tower on the default mode", () => {
    const level = makeLevel(["gumdrop"]);
    const state = createBattle(level, 1);
    stepSimulation(
      state,
      level,
      [{ kind: "placeTower", slotId: "s1", characterId: SHIRO.id }],
      0,
    );

    expect(state.towers[0].targeting).toBe("first");
  });

  it("first shoots the enemy that has walked the furthest", () => {
    expect(firstVictim(null)).toBe("gumdrop");
    expect(firstVictim("first")).toBe("gumdrop");
  });

  it("strongest shoots the enemy with the most hit points", () => {
    expect(firstVictim("strongest")).toBe("chocolate");
  });

  it("weakest shoots the enemy with the fewest hit points", () => {
    expect(firstVictim("weakest")).toBe("marshmallow");
  });

  it("flying shoots the flyer even when walkers are further ahead", () => {
    const level = makeLevel(["gumdrop", "chocolate", "frosting-ghost"]);
    const state = createBattle(level, 1);
    const slotId = level.slots[0].id;

    stepSimulation(
      state,
      level,
      [
        { kind: "placeTower", slotId, characterId: SHIRO.id },
        { kind: "setTargeting", slotId, mode: "flying" },
      ],
      0,
    );
    state.towers[0].cooldownMs = 8000;
    stepSimulation(state, level, [{ kind: "startWave" }], STEP_MS);

    let victim: EnemyKind | null = null;
    for (let step = 0; step < 2000 && !victim; step += 1) {
      stepSimulation(state, level, [], STEP_MS);
      victim = state.enemies.find((each) => each.hp < each.maxHp)?.kind ?? null;
    }

    expect(victim).toBe("frosting-ghost");
  });

  it("a cannon never shoots a flyer, while other towers still do", () => {
    const run = (characterId: string) => {
      const level = makeLevel(["frosting-ghost"]);
      const state = createBattle(level, 1);
      stepSimulation(
        state,
        level,
        [{ kind: "placeTower", slotId: level.slots[0].id, characterId }],
        0,
      );
      stepSimulation(state, level, [{ kind: "startWave" }], STEP_MS);
      for (let step = 0; step < 4000 && state.phase === "wave"; step += 1) {
        stepSimulation(state, level, [], STEP_MS);
      }
      return state;
    };

    const cannon = run("chococat");
    expect(cannon.towers[0].totalDamage).toBe(0);
    expect(cannon.leaked).toBe(1);

    const sniper = run(SHIRO.id);
    expect(sniper.towers[0].totalDamage).toBeGreaterThan(0);
    expect(sniper.leaked).toBe(0);
  });

  it("a cannon still shoots walkers that share the road with flyers", () => {
    const level = makeLevel(["frosting-ghost", "gumdrop"]);
    const state = createBattle(level, 1);
    stepSimulation(
      state,
      level,
      [{ kind: "placeTower", slotId: level.slots[0].id, characterId: "chococat" }],
      0,
    );
    stepSimulation(state, level, [{ kind: "startWave" }], STEP_MS);
    for (let step = 0; step < 4000 && state.phase === "wave"; step += 1) {
      stepSimulation(state, level, [], STEP_MS);
    }

    expect(state.kills).toBe(1);
    expect(state.leaked).toBe(1);
  });

  it("refuses 'flying first' on a cannon", () => {
    const level = makeLevel(["gumdrop"]);
    const state = createBattle(level, 1);
    stepSimulation(
      state,
      level,
      [{ kind: "placeTower", slotId: "s1", characterId: "chococat" }],
      0,
    );

    expect(setTowerTargeting(state, "s1", "flying")).toBe(false);
    expect(state.towers[0].targeting).toBe("first");
    expect(setTowerTargeting(state, "s1", "strongest")).toBe(true);
  });

  it("changes one tower without touching the others", () => {
    const level = makeLevel(["gumdrop"]);
    const state = createBattle(level, 1);
    stepSimulation(
      state,
      level,
      [
        { kind: "placeTower", slotId: "s1", characterId: SHIRO.id },
        { kind: "placeTower", slotId: "s2", characterId: SHIRO.id },
      ],
      0,
    );

    expect(setTowerTargeting(state, "s2", "weakest")).toBe(true);

    expect(state.towers.map((tower) => tower.targeting)).toEqual([
      "first",
      "weakest",
    ]);
  });

  it("ignores empty slots, unknown modes and towers that do not aim", () => {
    const level = makeLevel(["gumdrop"]);
    const state = createBattle(level, 1);
    const cheer = CHARACTERS.find(
      (each) => ARCHETYPE_BY_ELEMENT[each.elements[0]] === "cheer",
    )!;
    stepSimulation(
      state,
      level,
      [{ kind: "placeTower", slotId: "s1", characterId: cheer.id }],
      0,
    );

    expect(setTowerTargeting(state, "s2", "weakest")).toBe(false);
    expect(setTowerTargeting(state, "s1", "weakest")).toBe(false);
    expect(
      setTowerTargeting(state, "s1", "nonsense" as never),
    ).toBe(false);
    expect(state.towers[0].targeting).toBe("first");
  });
});
