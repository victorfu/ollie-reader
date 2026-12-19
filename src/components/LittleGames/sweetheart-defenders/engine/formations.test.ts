import { describe, expect, it } from "vitest";
import { LEVELS } from "../data/levels";
import { tacticFor } from "../data/waveBuilder";
import { getEnemy } from "../data/enemies";
import { STEP_MS } from "../constants";
import { compileLevel, createBattle, stepSimulation } from "./simulation";
import { buildSpawnQueue } from "./waves";
import { escortTarget, inSlipstream } from "./eliteTactics";

describe("campaign pressure and lane assignments", () => {
  it.each(LEVELS)("$nameZh has ten playable schedules with a distinct second half", spec => {
    const entries = new Set<number>();
    expect(spec.waves).toHaveLength(10);
    for (const [i, wave] of spec.waves.entries()) {
      const schedule = buildSpawnQueue(wave, 0);
      expect(schedule[0].atMs).toBe(0);
      expect(wave.bonus).toBe(15 + 4 * i);
      expect(schedule.at(-1)!.atMs).toBeLessThan(20000);
      for (const group of wave.groups) {
        expect(group.count).toBeGreaterThan(0);
        expect(group.delayMs).toBeGreaterThanOrEqual(0);
        if (group.count > 1) expect(group.gapMs).toBeGreaterThanOrEqual(280);
        expect(spec.paths[group.pathIndex ?? 0]).toBeDefined();
        entries.add(group.pathIndex ?? 0);
      }
      if (i >= 5) {
        // A repeat with more units and the same timing is not a new attack.
        const rhythm = (n: number) => spec.waves[n].groups.map(g => [g.kind, g.delayMs, g.pathIndex]);
        expect(rhythm(i)).not.toEqual(rhythm(i - 5));
      }
    }
    expect(entries.size).toBe(spec.paths.length);
    const bosses = buildSpawnQueue(spec.waves[9], 0).filter(e => getEnemy(e.kind).boss);
    expect(bosses).toHaveLength(2);
    if (spec.paths.length > 1) expect(bosses[0].pathIndex).not.toBe(bosses[1].pathIndex);
  });

  it("teaches escort before slipstream and keeps the introduction free of both", () => {
    expect(LEVELS.findIndex(l => l.waves.some(w => w.escort))).toBe(2);
    expect(LEVELS.findIndex(l => l.waves.some(w => w.slipstream))).toBe(4);
  });

  it("gives a nearby ally one shield on the actual corridor schedule", () => {
    const level = compileLevel(LEVELS[2]);
    const state = createBattle(level, 99);
    state.waveIndex = 2;
    stepSimulation(state, level, [{ kind: "startWave" }], STEP_MS);
    for (let i = 0; i < 4000 / STEP_MS; i++) stepSimulation(state, level, [], STEP_MS);
    const ally = state.enemies.find(e => e.escortShield)!;
    expect(ally.kind).toBe("gumdrop");
    expect(ally.shieldHp).toBe(Math.ceil(ally.maxHp * 0.4));
    const guard = state.enemies.find(e => e.escortSpent)!;
    expect(escortTarget({ ...guard, escortSpent: false }, [{ ...ally, escortShield: undefined, pathIndex: 1 }])).toBeUndefined();
  });

  it("restricts the speed boost to the leader's lane and stops it on stun", () => {
    const level = compileLevel(LEVELS[6]);
    const groups = level.spec.waves[7].groups;
    expect(tacticFor(groups[1], groups)).toBe("slipstream");
    expect(tacticFor(groups[3], groups)).toBeUndefined();
    const state = createBattle(level, 8);
    state.waveIndex = 7;
    stepSimulation(state, level, [{ kind: "startWave" }], STEP_MS);
    for (let i = 0; i < 2000 / STEP_MS; i++) stepSimulation(state, level, [], STEP_MS);
    const leader = state.enemies.find(e => e.kind === "lollipop")!;
    const soda = state.enemies.find(e => e.boosted)!;
    expect(soda.kind).toBe("soda");
    expect(soda.pathIndex).toBe(leader.pathIndex);
    expect(inSlipstream({ ...soda, pathIndex: 0 }, [leader])).toBe(false);
    leader.stunMs = 500;
    stepSimulation(state, level, [], STEP_MS);
    expect(soda.boosted).toBe(false);
  });
});
