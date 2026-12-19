import { describe, expect, it } from "vitest";
import { CHARACTERS, DEFAULT_ROSTER_IDS, getCharacter } from "../data/characters";
import { LEVELS } from "../data/levels";
import { SHOP_CHALLENGE } from "../data/shopChallenge";
import { candidateSquads, chooseSquad } from "./autoSquad";
import { getTowerStats } from "./combat";
import { getPlaceCost } from "./economy";
import { canHitFlying } from "./targeting";

const starters = CHARACTERS.filter((pet) => DEFAULT_ROSTER_IDS.includes(pet.id));

describe("關卡自動選隊", () => {
  it("only considers owned, distinct friends with an affordable attacking opener", () => {
    for (const level of [...LEVELS, SHOP_CHALLENGE]) {
      const teams = candidateSquads(level, [...starters, starters[0]]);
      expect(teams.length).toBeGreaterThanOrEqual(6);
      for (const ids of teams) {
        expect(new Set(ids).size).toBe(5);
        expect(ids.every((id) => DEFAULT_ROSTER_IDS.includes(id))).toBe(true);
        const opener = getCharacter(ids[0])!;
        expect(getTowerStats(opener, 1).damage).toBeGreaterThan(0);
        expect(getPlaceCost(opener)).toBeLessThanOrEqual(level.startingFrosting);
      }
    }
  });

  it("does not invent attackers for an empty or support-only roster", () => {
    const cheer = CHARACTERS.filter((pet) => getTowerStats(pet, 1).archetype === "cheer");
    expect(candidateSquads(LEVELS[0], [])).toEqual([]);
    expect(candidateSquads(LEVELS[0], cheer)).toEqual([]);
    expect(chooseSquad(LEVELS[0], [])).toBeUndefined();
  });

  it("starts with anti-air against an all-flying wave and can use unlocked characters", () => {
    const level = {
      ...LEVELS[0],
      waves: [{ bonus: 0, groups: [{ kind: "frosting-ghost" as const, count: 12, gapMs: 400, delayMs: 0 }] }],
    };
    const teams = candidateSquads(level, CHARACTERS);
    const stats = getTowerStats(getCharacter(teams[0][0])!, 1);
    expect(canHitFlying(stats.archetype)).toBe(true);
    expect(teams.flat().some((id) => !DEFAULT_ROSTER_IDS.includes(id))).toBe(true);
  });

  it("prefers a team which can clear the real level over a non-attacking team", () => {
    const cheer = CHARACTERS.find((pet) => getTowerStats(pet, 1).archetype === "cheer")!;
    const expected = candidateSquads(LEVELS[0], starters)[0];
    const result = chooseSquad(LEVELS[0], [[cheer.id], expected]);
    expect(result).toMatchObject({ ids: expected, cleared: true, cakes: 12 });
  });
});
