import { expect, it } from "vitest";
import { CHARACTERS, getCharacter } from "../data/characters";
import { ARCHETYPE_BY_ELEMENT } from "../data/elements";
import { LEVELS } from "../data/levels";
import { SHOP_CHALLENGE } from "../data/shopChallenge";
import { getPlacementCost } from "./economy";
import { compilePath } from "./path";
import { coveredLength, scoutGroup } from "./scouting";
import { compileLevel, getTowerStatsAtSlot } from "./simulation";

const sniper = getCharacter("shiro")!;
const cannon = getCharacter("chococat")!;
const cheer = CHARACTERS.find(pet => ARCHETYPE_BY_ELEMENT[pet.elements[0]] === "cheer")!;

it("clips at segment ends and sums repeated passes without counting tangency", () => {
  const path = compilePath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }]);
  expect(coveredLength(path, { x: 0, y: 0 }, 3)).toBeCloseTo(6);
  expect(coveredLength(path, { x: 5, y: 3 }, 5)).toBeCloseTo(16);
  expect(coveredLength(path, { x: 5, y: 5 }, 5)).toBe(0);
});

it("respects shortcuts, occupied spots, existing copies and support towers", () => {
  const level = compileLevel(LEVELS[1]);
  const air = { kind: "frosting-ghost" as const, pathIndex: 1, count: 1, delayMs: 0, gapMs: 0 };
  const squad = [sniper, cannon, cheer];
  const scout = scoutGroup(level, air, [], squad);
  expect(scout.path).toBe(level.flightPaths[1]);
  expect(scout.options[1].slot).toBeUndefined();
  expect(scout.options[2].slot).toBeUndefined();
  const slotId = scout.options[0].slot!.id;
  const tower = { slotId, characterId: sniper.id, level: 1 as const, spec: null };
  const review = scoutGroup(level, air, [tower], squad);
  expect(review.options[0].slot?.id).not.toBe(slotId);
  expect(review.options[0].cost).toBe(getPlacementCost([tower], sniper));
  expect(review.defenders[0].inRange).toBe(true);
  expect(scoutGroup(level, air, [{ ...tower, characterId: cannon.id }], squad).defenders[0].inRange).toBe(false);
  const full = level.slots.map(slot => ({ ...tower, slotId: slot.id }));
  expect(scoutGroup(level, air, full, squad).options.every(o => !o.slot)).toBe(true);
});

it.each([...LEVELS, SHOP_CHALLENGE])("uses the actual range and route for each $id group", spec => {
  const level = compileLevel(spec);
  for (const wave of spec.waves) {
    for (const group of wave.groups) {
      const { enemy, path, options } = scoutGroup(level, group, [], [sniper]);
      const route = (enemy.flying ? level.flightPaths : level.paths)[group.pathIndex ?? 0];
      expect(path).toBe(route);
      const best = Math.max(...level.slots.map(slot => {
        const stats = getTowerStatsAtSlot(level, slot.id, sniper, 1);
        return coveredLength(path, slot, stats.range);
      }));
      expect(options[0].seconds * enemy.speed).toBeCloseTo(best);
    }
  }
});
