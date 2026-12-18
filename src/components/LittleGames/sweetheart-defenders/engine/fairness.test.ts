import { describe, expect, it } from "vitest";
import {
  OVEN_VENT_DAMAGE,
  OVEN_VENT_INTERVAL_MS,
  compileLevel,
  createBattle,
  getThreatScale,
  stepSimulation,
  type CompiledLevel,
} from "./simulation";
import { getEnemyHp } from "./waves";
import { MAX_SQUAD_SIZE, STEP_MS } from "../constants";
import { CHARACTERS } from "../data/characters";
import {
  ARCHETYPE_BY_ELEMENT,
  BOSS_STUN_DURATION_RATIO,
  BOSS_STUN_IMMUNITY_MS,
} from "../data/elements";
import { SUMMON_BOUNTY_CAP_RATIO, getEnemy } from "../data/enemies";
import {
  CHARGE_TIME_MS,
  DUPLICATE_FALLOFF,
  TEAM_ULTIMATE_BASE,
  ULTIMATE_BASE,
  duplicateWeight,
  ultimateStatusFor,
} from "../data/ultimates";
import type {
  BattleState,
  Command,
  EnemyKind,
  LevelSpec,
  LiveEnemy,
  TowerArchetype,
} from "../types";

/**
 * 這一檔鎖的是「不能被鑽漏洞」的規則：減速不會被弱效果無限續期、絕招不會在
 * 沒有怪的時候被白白按掉、同一個角色鋪滿全場不會讓絕招又快又猛、Boss 不會被
 * 催眠塔定到天荒地老，以及大絕招到後期仍然有感。
 */

function characterFor(archetype: TowerArchetype) {
  const found = CHARACTERS.find(
    (character) =>
      character.rarity === "common" &&
      ARCHETYPE_BY_ELEMENT[character.elements[0]] === archetype,
  );
  if (!found) throw new Error(`沒有任何 common 角色的打法是 ${archetype}`);
  return found;
}

function makeLevel(overrides: Partial<LevelSpec> = {}): CompiledLevel {
  return compileLevel({
    id: "fairness-test",
    nameZh: "公平性測試",
    paths: [
      [
        { x: -60, y: 300 },
        { x: 1240, y: 300 },
      ],
    ],
    slotPlan: { count: 4 },
    waves: [
      {
        groups: [{ kind: "chocolate", count: 1, gapMs: 0, delayMs: 0 }],
        bonus: 0,
      },
    ],
    startingFrosting: 100_000,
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

function wave(kind: EnemyKind, count = 1) {
  return [{ groups: [{ kind, count, gapMs: 0, delayMs: 0 }], bonus: 0 }];
}

function run(
  state: BattleState,
  level: CompiledLevel,
  steps: number,
  commands: Command[] = [],
) {
  for (let i = 0; i < steps; i += 1) {
    stepSimulation(state, level, i === 0 ? commands : [], STEP_MS);
  }
  return state;
}

const seconds = (n: number) => Math.ceil((n * 1000) / STEP_MS);

/** 把怪搬到某個塔位正前方的路上，並給牠打不完的血。 */
function parkInFrontOf(
  level: CompiledLevel,
  enemy: LiveEnemy,
  slotIndex: number,
) {
  // 測試關的路是從 x=-60 開始的水平線，所以 distance = x + 60。
  enemy.distance = level.slots[slotIndex].x + 60;
  enemy.x = level.slots[slotIndex].x;
  enemy.y = 300;
  enemy.hp = 1_000_000;
  enemy.maxHp = 1_000_000;
}

function start(level: CompiledLevel, placements: [number, string][]) {
  const state = createBattle(level, 1);
  run(state, level, 1, [
    ...placements.map(
      ([slotIndex, characterId]): Command => ({
        kind: "placeTower",
        slotId: level.slots[slotIndex].id,
        characterId,
      }),
    ),
    { kind: "startWave" },
  ]);
  return state;
}

describe("slow stacking", () => {
  it("drops back to the weaker slow once the strong one runs out", () => {
    // 糖漿塔的普攻（0.35、每 0.7 秒刷新）+ 糖漿大浪絕招（0.5、只有四秒）。
    const syrup = characterFor("syrup");
    const level = makeLevel();
    const state = start(level, [[0, syrup.id]]);
    const enemy = state.enemies[0];
    parkInFrontOf(level, enemy, 0);

    state.ultimateCharge[syrup.id] = 1;
    run(state, level, seconds(1), [
      { kind: "castUltimate", characterId: syrup.id },
    ]);
    expect(enemy.slowFactor).toBe(ULTIMATE_BASE.syrup.slowFactor);

    // 絕招的四秒過完之後，塔還在持續補弱的那一層。
    run(state, level, seconds(ULTIMATE_BASE.syrup.durationMs / 1000 + 0.5));
    // 怪走得很慢但還是會走，確認牠仍在射程內被普攻黏著。
    expect(enemy.slowMs).toBeGreaterThan(0);
    expect(enemy.slowFactor).toBeGreaterThan(0);
    expect(enemy.slowFactor).toBeLessThan(ULTIMATE_BASE.syrup.slowFactor);
  });

  it("hands every still-running slow to the split children", () => {
    const level = makeLevel({ waves: wave("soda") });
    const state = start(level, []);
    const soda = state.enemies[0];
    soda.slows = [
      { factor: 0.5, ms: 400 },
      { factor: 0.2, ms: 3000 },
    ];
    // 持續傷害把牠打破，分裂走 defeatEnemy。
    soda.dotDps = 1_000_000;
    soda.dotMs = 100;

    run(state, level, 1);

    const minis = state.enemies.filter((enemy) => enemy.kind === "soda-mini");
    expect(minis).toHaveLength(2);
    for (const mini of minis) {
      expect(mini.slows.map((slow) => slow.factor).sort()).toEqual([0.2, 0.5]);
      // 不能共用同一個陣列，否則兩隻的倒數會互相扣。
      expect(mini.slows).not.toBe(minis[0] === mini ? minis[1].slows : minis[0].slows);
    }

    run(state, level, seconds(0.6));
    expect(minis[0].slowFactor).toBe(0.2);
  });
});

describe("ultimates that need a target", () => {
  it.each(["sniper", "lullaby", "syrup", "vine", "burst", "cannon"] as const)(
    "%s keeps its charge when no enemy is in play",
    (archetype) => {
      const character = characterFor(archetype);
      const level = makeLevel();
      const state = createBattle(level, 1);
      run(state, level, 1, [
        {
          kind: "placeTower",
          slotId: level.slots[0].id,
          characterId: character.id,
        },
      ]);
      state.ultimateCharge[character.id] = 1;
      expect(state.phase).toBe("prep");

      run(state, level, 1, [
        { kind: "castUltimate", characterId: character.id },
      ]);

      expect(state.ultimateCharge[character.id]).toBe(1);
      // 沒放出去就不該幫隊伍量表充能。
      expect(state.teamCharge).toBe(0);
    },
  );

  it("reports why a button cannot be pressed", () => {
    const base = { onField: true, charge: 1, hasEnemies: true };

    expect(ultimateStatusFor({ ...base, archetype: "cannon" })).toBe("ready");
    expect(
      ultimateStatusFor({ ...base, archetype: "cannon", hasEnemies: false }),
    ).toBe("noTargets");
    // 彈幕與大合唱是幫自己人加速，沒有怪也放得出去。
    expect(
      ultimateStatusFor({ ...base, archetype: "cheer", hasEnemies: false }),
    ).toBe("ready");
    expect(
      ultimateStatusFor({ ...base, archetype: "cannon", charge: 0.99 }),
    ).toBe("charging");
    expect(
      ultimateStatusFor({ ...base, archetype: "cannon", onField: false }),
    ).toBe("notOnField");
  });
});

describe("duplicate towers of one character", () => {
  it("charges from time once per character, however many towers it has", () => {
    // 應援塔傷害是 0，充能只剩時間那一條，可以精準比對。
    const cheerleader = characterFor("cheer");

    const chargeWith = (towerCount: number) => {
      const level = makeLevel();
      const state = start(
        level,
        Array.from(
          { length: towerCount },
          (_, index): [number, string] => [index, cheerleader.id],
        ),
      );
      run(state, level, seconds(5));
      return state.ultimateCharge[cheerleader.id];
    };

    expect(chargeWith(1)).toBeGreaterThan(0);
    expect(chargeWith(4)).toBeCloseTo(chargeWith(1), 6);
    expect(chargeWith(1)).toBeCloseTo((5000 + STEP_MS) / CHARGE_TIME_MS, 2);
  });

  it("gives each extra tower a sharply smaller share", () => {
    expect(duplicateWeight(0)).toBe(1);
    expect(duplicateWeight(1)).toBe(DUPLICATE_FALLOFF);
    expect(duplicateWeight(2)).toBe(DUPLICATE_FALLOFF ** 2);

    // 把最後一關的 19 個塔位全放同一隻，加總也到不了兩座塔的份量。
    const total = Array.from({ length: 19 }, (_, rank) =>
      duplicateWeight(rank),
    ).reduce((sum, weight) => sum + weight, 0);
    expect(total).toBeLessThan(2);
  });

  it("caps the damage charge of duplicates well below one share per tower", () => {
    // 狙擊射程夠遠，短短一條路上的四座塔都打得到同一隻怪。
    const shooter = characterFor("sniper");

    const chargeWith = (slotIndexes: number[]) => {
      const level = makeLevel({
        paths: [
          [
            { x: -60, y: 300 },
            { x: 600, y: 300 },
          ],
        ],
      });
      const state = start(
        level,
        slotIndexes.map((index): [number, string] => [index, shooter.id]),
      );
      const enemy = state.enemies[0];
      enemy.distance = 330;
      enemy.hp = 1_000_000;
      enemy.maxHp = 1_000_000;
      enemy.stunMs = 60_000;
      run(state, level, seconds(6));
      return { state, charge: state.ultimateCharge[shooter.id] ?? 0 };
    };

    const all = chargeWith([0, 1, 2, 3]);
    // 充能不能滿，否則比不出差別。
    expect(all.charge).toBeLessThan(1);

    const timeShare = all.state.timeMs / CHARGE_TIME_MS;
    const damageShare = all.charge - timeShare;
    const best = Math.max(
      ...all.state.towers.map((tower) => tower.totalDamage),
    );
    const total = all.state.towers.reduce(
      (sum, tower) => sum + tower.totalDamage,
      0,
    );
    // 四座都打得到怪，這個比較才有意義。
    expect(total).toBeGreaterThan(best * 2);
    // 傷害充能：打最多的那座算全額，其餘加起來不到它的一倍。
    expect(damageShare).toBeGreaterThan(0);
    expect(damageShare).toBeLessThan((best * 2) / 900);
  });

  it("fires the ultimate at full strength once, then with diminishing copies", () => {
    const sniper = characterFor("sniper");

    const ultimateDamage = (towerCount: number) => {
      const level = makeLevel();
      const state = start(
        level,
        Array.from(
          { length: towerCount },
          (_, index): [number, string] => [index, sniper.id],
        ),
      );
      const enemy = state.enemies[0];
      parkInFrontOf(level, enemy, 0);
      state.ultimateCharge[sniper.id] = 1;
      const before = enemy.hp;
      stepSimulation(
        state,
        level,
        [{ kind: "castUltimate", characterId: sniper.id }],
        0,
      );
      return before - enemy.hp;
    };

    const single = ultimateDamage(1);
    expect(single).toBeGreaterThan(0);
    expect(ultimateDamage(3)).toBeCloseTo(
      single * (1 + DUPLICATE_FALLOFF + DUPLICATE_FALLOFF ** 2),
      5,
    );
    expect(ultimateDamage(4)).toBeLessThan(single * 2);
  });

  it("lets the strongest tower take the full-strength cast", () => {
    const sniper = characterFor("sniper");
    const level = makeLevel();
    const state = start(level, [
      [0, sniper.id],
      [1, sniper.id],
    ]);
    // 後放的那座升到 3 級；它才是該打出全額那一發的塔。
    stepSimulation(
      state,
      level,
      [
        { kind: "upgradeTower", slotId: level.slots[1].id },
        { kind: "upgradeTower", slotId: level.slots[1].id },
      ],
      0,
    );
    const enemy = state.enemies[0];
    parkInFrontOf(level, enemy, 0);
    state.ultimateCharge[sniper.id] = 1;
    // 開場那一步可能已經打過一發普攻，歸零之後只看絕招。
    for (const tower of state.towers) tower.totalDamage = 0;

    stepSimulation(
      state,
      level,
      [{ kind: "castUltimate", characterId: sniper.id }],
      0,
    );

    const [weak, strong] = state.towers;
    // 3 級的傷害是 1 級的 2.05 倍；全額給了強的那座，弱的只剩一半。
    expect(strong.totalDamage / weak.totalDamage).toBeCloseTo(
      2.05 / DUPLICATE_FALLOFF,
      5,
    );
  });
});

describe("boss stun resistance", () => {
  const lullaby = characterFor("lullaby");

  function bossBattle(kind: EnemyKind = "macaron-queen") {
    const level = makeLevel({ waves: wave(kind) });
    const state = start(level, [[0, lullaby.id]]);
    const boss = state.enemies[0];
    parkInFrontOf(level, boss, 0);
    // 這幾條只驗絕招，別讓普攻的機率暈眩攪進來。
    state.towers[0].cooldownMs = 10_000_000;
    return { level, state, boss };
  }

  function castLullaby(state: BattleState, level: CompiledLevel) {
    state.ultimateCharge[lullaby.id] = 1;
    stepSimulation(
      state,
      level,
      [{ kind: "castUltimate", characterId: lullaby.id }],
      0,
    );
  }

  it("shortens stuns on a boss", () => {
    const { level, state, boss } = bossBattle();

    castLullaby(state, level);

    expect(boss.stunMs).toBeCloseTo(
      ULTIMATE_BASE.lullaby.stunMs * BOSS_STUN_DURATION_RATIO,
      5,
    );
  });

  it("cannot be stretched or re-applied until the immunity window passes", () => {
    const { level, state, boss } = bossBattle();
    castLullaby(state, level);
    const stunMs = boss.stunMs;

    // 還在暈的時候再放一次：不能延長。
    run(state, level, seconds(0.5));
    castLullaby(state, level);
    expect(boss.stunMs).toBeLessThan(stunMs);

    // 醒來之後的免疫期內完全暈不了。
    run(state, level, seconds(stunMs / 1000));
    expect(boss.stunMs).toBe(0);
    castLullaby(state, level);
    expect(boss.stunMs).toBe(0);

    // 免疫期過了才能再暈一次。
    run(state, level, seconds(BOSS_STUN_IMMUNITY_MS / 1000 + 0.1));
    // 這幾秒牠一直在走，搬回射程內再放。
    parkInFrontOf(level, boss, 0);
    castLullaby(state, level);
    expect(boss.stunMs).toBeGreaterThan(0);
  });

  it("leaves ordinary enemies fully stunnable", () => {
    const level = makeLevel();
    const state = start(level, [[0, lullaby.id]]);
    const enemy = state.enemies[0];
    parkInFrontOf(level, enemy, 0);
    state.towers[0].cooldownMs = 10_000_000;

    castLullaby(state, level);
    expect(enemy.stunMs).toBe(ULTIMATE_BASE.lullaby.stunMs);
    run(state, level, seconds(ULTIMATE_BASE.lullaby.stunMs / 1000 + 0.1));
    castLullaby(state, level);
    expect(enemy.stunMs).toBe(ULTIMATE_BASE.lullaby.stunMs);
  });

  it("freezes the shield and summon timers while the boss sleeps", () => {
    for (const kind of ["macaron-queen", "pudding-king"] as const) {
      const { level, state, boss } = bossBattle(kind);
      const spec = getEnemy(kind);
      const everyMs = (spec.shield ?? spec.summon)!.everyMs;
      const shieldBefore = boss.shieldHp;
      const population = state.enemies.length;

      // 直接把牠定住比技能間隔更久；醒著的話這段時間一定會上盾／召喚。
      boss.stunMs = everyMs + 2000;
      run(state, level, seconds((everyMs + 1500) / 1000));

      expect(boss.stunMs).toBeGreaterThan(0);
      expect(boss.shieldHp).toBe(shieldBefore);
      expect(state.enemies).toHaveLength(population);
    }
  });

  /** 讓布丁大王召喚一輪，回傳打倒其中一隻小兵賺到多少糖霜。 */
  function frostingFromOneMinion(bountyAlreadyPromised: number) {
    const level = makeLevel({ waves: wave("pudding-king") });
    const state = start(level, []);
    state.enemies[0].summonBounty = bountyAlreadyPromised;
    run(
      state,
      level,
      seconds(getEnemy("pudding-king").summon!.everyMs / 1000 + 0.2),
    );

    const minion = state.enemies.find((enemy) => enemy.kind === "gumdrop");
    expect(minion).toBeDefined();
    const frosting = state.frosting;
    const kills = state.kills;
    minion!.dotDps = 1_000_000;
    minion!.dotMs = 100;

    run(state, level, 1);

    expect(state.kills).toBe(kills + 1);
    return state.frosting - frosting;
  }

  it("still pays for the minions a boss summons on a normal walk", () => {
    expect(frostingFromOneMinion(0)).toBe(getEnemy("gumdrop").reward);
  });

  it("stops paying once a boss's minions have hit the bounty cap", () => {
    expect(
      frostingFromOneMinion(
        getEnemy("pudding-king").reward * SUMMON_BOUNTY_CAP_RATIO,
      ),
    ).toBe(0);
  });

  /**
   * 全場催眠塔的回歸測試。
   *
   * 修正前：4 級「沉睡」催眠塔每 0.85 秒有 70% 機率暈一秒，鋪滿之後 Boss 永遠
   * 站在原地；馬卡龍女王的護盾（每 6.5 秒 320）又補得比催眠塔的輸出快，第 5 波
   * 永遠打不完。
   */
  function allLullabyBossWave(kind: EnemyKind) {
    const level = makeLevel({
      paths: [
        [
          { x: -60, y: 120 },
          { x: 1180, y: 120 },
          { x: 1180, y: 360 },
          { x: 100, y: 360 },
          { x: 100, y: 600 },
          { x: 1240, y: 600 },
        ],
      ],
      slotPlan: { count: 16 },
      waves: wave(kind),
      hpScale: 1.5,
    });
    const state = createBattle(level, 7);
    const commands: Command[] = level.slots.flatMap((slot): Command[] => [
      { kind: "placeTower", slotId: slot.id, characterId: lullaby.id },
      { kind: "upgradeTower", slotId: slot.id },
      { kind: "upgradeTower", slotId: slot.id },
      // a =「沉睡」：暈眩機率最高的那條專精
      { kind: "upgradeTower", slotId: slot.id, spec: "a" },
    ]);
    stepSimulation(state, level, [...commands, { kind: "startWave" }], STEP_MS);
    expect(state.towers.every((tower) => tower.level === 4)).toBe(true);
    return { level, state };
  }

  it("never lets an all-lullaby field hold a boss in place for long", () => {
    const { level, state } = allLullabyBossWave("macaron-queen");
    let stunnedSteps = 0;
    let bossSteps = 0;
    let longestStandstill = 0;
    let standstill = 0;

    for (let step = 0; step < seconds(120); step += 1) {
      state.ultimateCharge[lullaby.id] = 1;
      stepSimulation(
        state,
        level,
        [{ kind: "castUltimate", characterId: lullaby.id }],
        STEP_MS,
      );
      const boss = state.enemies.find((enemy) => getEnemy(enemy.kind).boss);
      if (!boss) break;

      bossSteps += 1;
      if (boss.stunMs > 0) {
        stunnedSteps += 1;
        standstill += 1;
        longestStandstill = Math.max(longestStandstill, standstill);
      } else {
        standstill = 0;
      }
    }

    expect(bossSteps).toBeGreaterThan(seconds(5));
    // 每一輪最多暈「縮短後的全體睡著」那麼久，之後是免疫期。
    expect(longestStandstill * STEP_MS).toBeLessThanOrEqual(
      ULTIMATE_BASE.lullaby.stunMs * BOSS_STUN_DURATION_RATIO + STEP_MS,
    );
    expect(stunnedSteps / bossSteps).toBeLessThan(0.3);
  });

  it.each(["macaron-queen", "pudding-king", "cake-titan"] as const)(
    "always finishes a %s wave against an all-lullaby field",
    (kind) => {
      const { level, state } = allLullabyBossWave(kind);
      const frostingAtStart = state.frosting;

      // 路全長約 4700px，最慢的 Boss 29px/s，不受干擾要走 160 秒左右。
      // 六分鐘還沒結束就是被卡住了。
      for (let step = 0; step < seconds(360); step += 1) {
        state.ultimateCharge[lullaby.id] = 1;
        stepSimulation(
          state,
          level,
          [{ kind: "castUltimate", characterId: lullaby.id }],
          STEP_MS,
        );
        if (state.phase !== "wave") break;
      }

      expect(state.phase).not.toBe("wave");
      // 召喚出來的小兵不能拿來刷糖霜：整波的收入頂多是 Boss 本人的賞金
      // 加上小兵的賞金上限。
      expect(state.frosting - frostingAtStart).toBeLessThanOrEqual(
        getEnemy(kind).reward * (1 + SUMMON_BOUNTY_CAP_RATIO),
      );
    },
  );
});

describe("flat damage keeps up with the enemies", () => {
  const cheerleaders = CHARACTERS.filter(
    (character) => ARCHETYPE_BY_ELEMENT[character.elements[0]] === "cheer",
  );

  it("scales the team ultimate with the level and the wave", () => {
    const level = makeLevel({ hpScale: 1.8, waves: wave("chocolate", 3) });
    const state = start(level, [
      [0, cheerleaders[0].id],
      [1, cheerleaders[1].id],
    ]);
    const enemy = state.enemies[0];
    enemy.hp = 1_000_000;
    state.waveIndex = 9;
    state.teamCharge = 1;

    stepSimulation(state, level, [{ kind: "castTeamUltimate" }], 0);

    // 第 10 波雜兵的血是第 1 波的 2.8 倍，再乘上這張圖的 hpScale。
    const expected = TEAM_ULTIMATE_BASE.damagePerMember * 2 * 1.8 * 2.8;
    expect(getThreatScale(level, 9)).toBeCloseTo(1.8 * 2.8, 6);
    expect(1_000_000 - enemy.hp).toBeCloseTo(expected, 5);
  });

  it("stays a big button late on without deleting bosses", () => {
    // 最後一關、最後一波、滿隊。
    const hpScale = 1.85;
    const damage =
      TEAM_ULTIMATE_BASE.damagePerMember *
      MAX_SQUAD_SIZE *
      getThreatScale(makeLevel({ hpScale }), 9);

    // 最基本的雜兵一發帶走……
    expect(damage).toBeGreaterThan(getEnemyHp("gumdrop", 9, hpScale));
    expect(damage).toBeGreaterThan(getEnemyHp("soda", 9, hpScale));
    // ……硬一點的要靠塔補刀……
    expect(damage).toBeLessThan(getEnemyHp("chocolate", 9, hpScale));
    // ……Boss 只掉一小段血。
    expect(damage).toBeLessThan(getEnemyHp("cake-titan", 9, hpScale) * 0.1);
    expect(damage).toBeLessThan(getEnemyHp("macaron-queen", 9, hpScale) * 0.1);
  });

  it("scales the oven vent the same way", () => {
    const level = makeLevel({
      hpScale: 2,
      zones: [{ kind: "ovenVent", x: 300, y: 300, radius: 90 }],
    });
    const state = start(level, []);
    const enemy = state.enemies[0];
    enemy.distance = 360;
    enemy.hp = 1_000_000;
    enemy.stunMs = 60_000;

    run(state, level, seconds(OVEN_VENT_INTERVAL_MS / 1000 + 0.1));

    expect(1_000_000 - enemy.hp).toBeCloseTo(OVEN_VENT_DAMAGE * 2, 5);
  });
});

