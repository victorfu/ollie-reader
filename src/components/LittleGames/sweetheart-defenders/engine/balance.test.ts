import { describe, expect, it } from "vitest";
import { compileLevel, createBattle, stepSimulation } from "./simulation";
import { getPlaceCost, getPlacementCost } from "./economy";
import { DEFAULT_ROSTER_IDS, getCharacter } from "../data/characters";
import { LEVELS } from "../data/levels";
import { CHARGE_TIME_MS } from "../data/ultimates";
import { MAX_SQUAD_SIZE, STEP_MS } from "../constants";

/**
 * 不靠機器人整場打完就能驗的平衡護欄：同角色的加價、絕招的充能速度。
 *
 * 用機器人量「每一關每支隊伍打不打得過」的在隔壁三個檔案：
 * - balance.ultimates.test.ts：絕招一亮就按
 * - balance.noUltimates.test.ts：完全不按絕招
 * - balance.mono.test.ts：只帶一隻角色
 */

const FINALE = LEVELS[LEVELS.length - 1];

describe("the rising price of duplicates", () => {
  it("costs a mono build far more than a mixed squad for the same slots", () => {
    const slots = compileLevel(FINALE).slots.length;
    const fillCost = (squad: string[]) => {
      const towers: { characterId: string }[] = [];
      let total = 0;
      for (let index = 0; index < slots; index += 1) {
        const pet = getCharacter(squad[index % squad.length])!;
        total += getPlacementCost(towers, pet);
        towers.push({ characterId: pet.id });
      }
      return total;
    };

    const base = slots * getPlaceCost(getCharacter("chococat")!);
    const mono = fillCost(["chococat"]);
    const mixed = fillCost(DEFAULT_ROSTER_IDS.slice(0, MAX_SQUAD_SIZE));

    // 鋪滿同一隻要兩倍半以上的錢；五隻輪流放只多三成左右。
    expect(mono).toBeGreaterThan(base * 2.5);
    expect(mixed).toBeLessThan(base * 1.35);
  });
});

describe("ultimates are a strong help, not a guaranteed three stars", () => {
  /**
   * 一座滿級的速射對著打不死的 Boss 一直打，絕招多久充滿一次。
   *
   * 充能有時間與傷害兩條路，滿級塔幾乎全靠傷害那一條——改動前這座塔不到五秒
   * 就充滿一次，五隻角色輪流放等於絕招沒有空檔。
   */
  it("needs well over ten seconds to recharge even on a maxed tower that never stops shooting", () => {
    const level = compileLevel({
      ...FINALE,
      id: "recharge-test",
      paths: [
        [
          { x: -60, y: 300 },
          { x: 1240, y: 300 },
        ],
      ],
      slotPlan: { count: 1 },
      zones: [],
      props: [],
      hpScale: 1,
      waves: [
        {
          groups: [{ kind: "cake-titan", count: 1, gapMs: 0, delayMs: 0 }],
          bonus: 0,
        },
      ],
      startingFrosting: 100_000,
    });
    const state = createBattle(level, 1);
    const slotId = level.slots[0].id;

    stepSimulation(
      state,
      level,
      [
        { kind: "placeTower", slotId, characterId: "pochacco" },
        { kind: "upgradeTower", slotId },
        { kind: "upgradeTower", slotId },
        { kind: "upgradeTower", slotId, spec: "a" },
        { kind: "startWave" },
      ],
      STEP_MS,
    );

    // 等 Boss 走進射程、塔開始打，再把牠定住並補滿血，量一段乾淨的充能時間。
    const boss = () => state.enemies.find((enemy) => enemy.kind === "cake-titan")!;
    // （牠召喚的棉花糖跑得快，會先進射程；要等的是 Boss 本人被打到。）
    for (let step = 0; step < 6000 && boss().hp === boss().maxHp; step += 1) {
      stepSimulation(state, level, [], STEP_MS);
    }
    expect(boss().hp).toBeLessThan(boss().maxHp);

    state.ultimateCharge.pochacco = 0;
    let elapsedMs = 0;
    while (state.ultimateCharge.pochacco < 1 && elapsedMs < CHARGE_TIME_MS * 2) {
      const target = boss();
      target.hp = target.maxHp;
      target.stunMs = 1000;
      target.stunImmuneMs = 0;
      stepSimulation(state, level, [], STEP_MS);
      elapsedMs += STEP_MS;
    }

    expect(state.ultimateCharge.pochacco).toBe(1);
    expect(elapsedMs).toBeGreaterThan(10_000);
    // 但打得兇還是比乾等快得多——傷害充能仍然有意義。
    expect(elapsedMs).toBeLessThan(CHARGE_TIME_MS / 2);
  });
});
