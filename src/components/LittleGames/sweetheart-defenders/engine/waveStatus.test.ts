import { describe, expect, it } from "vitest";
import { LEVELS } from "../data/levels";
import { compileLevel, createBattle, stepSimulation } from "./simulation";
import { remainingCounts, sameCounts, nearCounter, nextArrival } from "./waveStatus";

describe("wave status", () => {
  it("counts spawned and pending enemies and tracks changes in either direction", () => {
    const level = compileLevel(LEVELS[0]);
    const state = createBattle(level, 1);
    stepSimulation(state, level, [{ kind: "startWave" }], 16);
    const counts = remainingCounts(state);
    expect(counts.gumdrop).toBe(state.enemies.length + state.spawnQueue.length);
    state.enemies.push({ ...state.enemies[0], kind: "soda-mini" });
    const split = remainingCounts(state);
    expect(split["soda-mini"]).toBe(1);
    expect(sameCounts(split, counts)).toBe(false);
    expect(sameCounts(counts, split)).toBe(false);
    expect(sameCounts(split, { ...split })).toBe(true);
    expect(sameCounts(split, { ...split, gumdrop: 0 })).toBe(false);
  });

  it("raises the alarm earlier for faster enemies", () => {
    expect(nearCounter({ kind: "chocolate", remaining: 215 })).toBe(false);
    expect(nearCounter({ kind: "marshmallow", remaining: 215 })).toBe(true);
  });
});

it("warns once per delayed pack using the simulation clock and the correct entrance", () => {
  const level = compileLevel(LEVELS[1]);
  const state = createBattle(level, 4);
  state.timeMs = 5000;
  expect(nextArrival(state)).toBeUndefined();
  stepSimulation(state, level, [{ kind: "startWave" }], 0);
  const alert = { kind: "soda", entrance: 2, seconds: 3 };
  expect(nextArrival(state)).toEqual(alert);
  stepSimulation(state, level, [], 0);
  expect(nextArrival(state)).toEqual(alert);
  state.timeMs += 2400;
  expect(nextArrival(state)).toBeUndefined();
});
