import { describe, expect, it } from "vitest";
import {
  applyGachaAttempt,
  assertGachaOutcome,
  canTransitionGachaPhase,
  createEmptyGachaSave,
  DEFAULT_MISS_RATE,
  GACHA_DUPLICATE_REFUND,
  GACHA_PITY_EMPTY_STREAK,
  nextGachaEmptyStreak,
  normalizeGachaEmptyStreak,
  normalizeGachaSave,
  pickGachaOutcome,
  pickGachaPull,
  resolveGachaOutcome,
  transitionGachaPhase,
} from "./gachaLogic";
import { GACHA_CHARACTER_IDS } from "./gachaTypes";

describe("gacha character ids", () => {
  it("contains 57 unique ids while preserving the original 12 order", () => {
    expect(GACHA_CHARACTER_IDS).toHaveLength(57);
    expect(new Set(GACHA_CHARACTER_IDS).size).toBe(57);
    expect(GACHA_CHARACTER_IDS.slice(0, 12)).toEqual([
      "hello-kitty",
      "my-melody",
      "cinnamoroll",
      "pompompurin",
      "little-twin-stars",
      "keroppi",
      "pochacco",
      "kuromi",
      "badtz-maru",
      "tuxedosam",
      "hangyodon",
      "gudetama",
    ]);
    expect(GACHA_CHARACTER_IDS.slice(-7)).toEqual([
      "doraemon",
      "dorami",
      "nobita-nobi",
      "shizuka-minamoto",
      "takeshi-goda",
      "suneo-honekawa",
      "dekisugi",
    ]);
  });
});

describe("pickGachaOutcome", () => {
  it("uses the first 50 percent of the RNG range for misses", () => {
    expect(DEFAULT_MISS_RATE).toBe(0.5);
    expect(pickGachaOutcome(() => 0)).toEqual({ kind: "miss" });
    expect(pickGachaOutcome(() => DEFAULT_MISS_RATE - Number.EPSILON)).toEqual({
      kind: "miss",
    });
  });

  it("maps the remaining range equally across all 57 characters", () => {
    GACHA_CHARACTER_IDS.forEach((characterId, index) => {
      const middleOfHitInterval = DEFAULT_MISS_RATE
        + ((index + 0.5) / GACHA_CHARACTER_IDS.length) * (1 - DEFAULT_MISS_RATE);
      expect(pickGachaOutcome(() => middleOfHitInterval)).toEqual({
        kind: "character",
        characterId,
      });
    });
  });

  it("handles the inclusive hit boundary and exclusive RNG upper boundary", () => {
    expect(pickGachaOutcome(() => DEFAULT_MISS_RATE)).toEqual({
      kind: "character",
      characterId: "hello-kitty",
    });
    expect(pickGachaOutcome(() => 0.9999999999999999)).toEqual({
      kind: "character",
      characterId: "dekisugi",
    });
  });

  it("supports adjustable miss rates including guaranteed hit and miss", () => {
    expect(pickGachaOutcome(() => 0.24, 0.25)).toEqual({ kind: "miss" });
    expect(pickGachaOutcome(() => 0.25, 0.25)).toEqual({
      kind: "character",
      characterId: "hello-kitty",
    });
    expect(pickGachaOutcome(() => 0, 0)).toEqual({
      kind: "character",
      characterId: "hello-kitty",
    });
    expect(pickGachaOutcome(() => 0.9999999999999999, 1)).toEqual({
      kind: "miss",
    });
  });

  it("rejects miss rates outside the supported range", () => {
    expect(() => pickGachaOutcome(() => 0.5, -0.01)).toThrow(RangeError);
    expect(() => pickGachaOutcome(() => 0.5, 1.01)).toThrow(RangeError);
    expect(() => pickGachaOutcome(() => 0.5, Number.NaN)).toThrow(RangeError);
  });

  it("rejects RNG values outside the Math.random contract", () => {
    expect(() => pickGachaOutcome(() => -0.01)).toThrow(RangeError);
    expect(() => pickGachaOutcome(() => 1)).toThrow(RangeError);
    expect(() => pickGachaOutcome(() => Number.NaN)).toThrow(RangeError);
  });
});

describe("gacha phase transitions", () => {
  it("allows the reveal sequence and a reset after reveal", () => {
    expect(transitionGachaPhase("idle", "coinInserted")).toBe("coinInserted");
    expect(transitionGachaPhase("coinInserted", "turning")).toBe("turning");
    expect(transitionGachaPhase("turning", "capsuleReady")).toBe("capsuleReady");
    expect(transitionGachaPhase("capsuleReady", "revealed")).toBe("revealed");
    expect(transitionGachaPhase("revealed", "idle")).toBe("idle");
  });

  it("allows cancellation or failure to reset an in-progress draw", () => {
    expect(canTransitionGachaPhase("coinInserted", "idle")).toBe(true);
    expect(canTransitionGachaPhase("turning", "idle")).toBe(true);
    expect(canTransitionGachaPhase("capsuleReady", "idle")).toBe(true);
  });

  it("rejects skipped and repeated phases", () => {
    expect(canTransitionGachaPhase("idle", "turning")).toBe(false);
    expect(() => transitionGachaPhase("idle", "revealed")).toThrow(
      "Invalid gacha phase transition",
    );
    expect(() => transitionGachaPhase("turning", "turning")).toThrow();
  });
});

describe("normalizeGachaSave", () => {
  it("normalizes counts while retaining keyed ownership for future ids", () => {
    expect(
      normalizeGachaSave({
        schemaVersion: 999,
        resetVersion: 4.9,
        totalDraws: -8,
        ownedCounts: {
          "hello-kitty": 2.9,
          kuromi: -4,
          gudetama: Number.NaN,
          unknown: 50,
        },
      }),
    ).toEqual({
      schemaVersion: 1,
      resetVersion: 4,
      totalDraws: 52,
      ownedCounts: { "hello-kitty": 2 },
      unknownOwnedCounts: { unknown: 50 },
    });
  });

  it("keeps keyed future ownership through multiple-version round trips", () => {
    const normalized = normalizeGachaSave({
      schemaVersion: 1,
      resetVersion: 2,
      totalDraws: 1,
      ownedCounts: {
        kuromi: 2,
        "future-character": 3,
        "later-character": 1,
      },
      unknownOwnedCounts: {
        "future-character": 2,
        "older-hidden-character": 4,
      },
    });

    const roundTripped = normalizeGachaSave(normalized);
    expect(roundTripped).toEqual({
      schemaVersion: 1,
      resetVersion: 2,
      totalDraws: 10,
      ownedCounts: { kuromi: 2 },
      unknownOwnedCounts: {
        "future-character": 3,
        "later-character": 1,
        "older-hidden-character": 4,
      },
    });
    expect(normalizeGachaSave(roundTripped)).toEqual(roundTripped);
  });

  it("promotes an id from hidden ownership when this client recognizes it", () => {
    expect(normalizeGachaSave({
      schemaVersion: 1,
      totalDraws: 3,
      ownedCounts: { kuromi: 1 },
      unknownOwnedCounts: { kuromi: 3 },
    })).toEqual({
      schemaVersion: 1,
      resetVersion: 0,
      totalDraws: 3,
      ownedCounts: { kuromi: 3 },
    });
  });

  it("migrates old V1 saves without resetVersion to version zero", () => {
    expect(
      normalizeGachaSave({
        schemaVersion: 1,
        totalDraws: 1,
        ownedCounts: { kuromi: 1 },
      }),
    ).toEqual({
      schemaVersion: 1,
      resetVersion: 0,
      totalDraws: 1,
      ownedCounts: { kuromi: 1 },
    });
  });

  it("returns a fresh empty save for malformed input", () => {
    const first = normalizeGachaSave(null);
    const second = normalizeGachaSave("broken");
    expect(first).toEqual(createEmptyGachaSave());
    expect(first).not.toBe(second);
    expect(first.ownedCounts).not.toBe(second.ownedCounts);
  });
});

describe("applyGachaAttempt", () => {
  it("counts an empty capsule without changing the collection", () => {
    const previous = {
      schemaVersion: 1 as const,
      resetVersion: 2,
      totalDraws: 3,
      ownedCounts: { kuromi: 2 },
    };

    expect(applyGachaAttempt(previous, { kind: "miss" })).toEqual({
      save: {
        schemaVersion: 1,
        resetVersion: 2,
        totalDraws: 4,
        ownedCounts: { kuromi: 2 },
      },
      result: {
        kind: "miss",
        totalDraws: 4,
      },
    });
    expect(previous.ownedCounts).toEqual({ kuromi: 2 });
  });

  it("unlocks a new character without mutating the previous save", () => {
    const previous = createEmptyGachaSave();
    const applied = applyGachaAttempt(previous, {
      kind: "character",
      characterId: "cinnamoroll",
    });

    expect(applied).toEqual({
      save: {
        schemaVersion: 1,
        resetVersion: 0,
        totalDraws: 1,
        ownedCounts: { cinnamoroll: 1 },
      },
      result: {
        kind: "character",
        characterId: "cinnamoroll",
        isNew: true,
        ownedCount: 1,
        totalDraws: 1,
      },
    });
    expect(previous).toEqual(createEmptyGachaSave());
  });

  it("increments a duplicate while preserving other owned characters", () => {
    const applied = applyGachaAttempt(
      {
        schemaVersion: 1,
        resetVersion: 3,
        totalDraws: 4,
        ownedCounts: { kuromi: 2, keroppi: 2 },
      },
      { kind: "character", characterId: "kuromi" },
    );

    expect(applied.save).toEqual({
      schemaVersion: 1,
      resetVersion: 3,
      totalDraws: 5,
      ownedCounts: { kuromi: 3, keroppi: 2 },
    });
    expect(applied.result).toEqual({
      kind: "character",
      characterId: "kuromi",
      isNew: false,
      ownedCount: 3,
      totalDraws: 5,
      refundedCoins: 20,
    });
  });

  it("rejects malformed outcomes at runtime", () => {
    expect(() =>
      applyGachaAttempt(
        createEmptyGachaSave(),
        { kind: "character", characterId: "unknown" } as never,
      ),
    ).toThrow("Invalid gacha outcome");
  });
});

describe("empty-streak pity", () => {
  it("attaches a uniformly picked fallback character to a missed pull", () => {
    const rolls = [0.1, 0];
    const outcome = pickGachaPull(() => rolls.shift() ?? 0, 0.5);
    expect(outcome).toEqual({
      kind: "miss",
      pityCharacterId: GACHA_CHARACTER_IDS[0],
    });

    const lastRolls = [0.1, 0.999999];
    expect(pickGachaPull(() => lastRolls.shift() ?? 0, 0.5)).toEqual({
      kind: "miss",
      pityCharacterId: GACHA_CHARACTER_IDS[GACHA_CHARACTER_IDS.length - 1],
    });
  });

  it("offers no fallback when the miss rate is 100 percent", () => {
    expect(pickGachaPull(() => 0.4, 1)).toEqual({ kind: "miss" });
  });

  it("leaves hits and a zero miss rate exactly as before", () => {
    expect(pickGachaPull(() => 0.5, 0.5)).toEqual(pickGachaOutcome(() => 0.5, 0.5));
    expect(pickGachaPull(() => 0, 0)).toEqual({
      kind: "character",
      characterId: GACHA_CHARACTER_IDS[0],
    });
  });

  it("turns a miss into the fallback only after two straight empties", () => {
    const miss = { kind: "miss", pityCharacterId: "kuromi" } as const;
    expect(resolveGachaOutcome(miss, 0)).toEqual({ kind: "miss" });
    expect(resolveGachaOutcome(miss, 1)).toEqual({ kind: "miss" });
    expect(resolveGachaOutcome(miss, GACHA_PITY_EMPTY_STREAK)).toEqual({
      kind: "character",
      characterId: "kuromi",
    });
    expect(resolveGachaOutcome(miss, 9)).toEqual({
      kind: "character",
      characterId: "kuromi",
    });
  });

  it("never guarantees a win without a fallback and never changes a hit", () => {
    expect(resolveGachaOutcome({ kind: "miss" }, 5)).toEqual({ kind: "miss" });
    expect(
      resolveGachaOutcome({ kind: "character", characterId: "keroppi" }, 5),
    ).toEqual({ kind: "character", characterId: "keroppi" });
  });

  it("counts consecutive empties and resets on any character", () => {
    expect(nextGachaEmptyStreak(0, { kind: "miss" })).toBe(1);
    expect(nextGachaEmptyStreak(1, { kind: "miss" })).toBe(2);
    expect(
      nextGachaEmptyStreak(2, { kind: "character", characterId: "kuromi" }),
    ).toBe(0);
  });

  it("reads a missing or malformed stored streak as zero", () => {
    expect(normalizeGachaEmptyStreak(undefined)).toBe(0);
    expect(normalizeGachaEmptyStreak("2")).toBe(0);
    expect(normalizeGachaEmptyStreak(-3)).toBe(0);
    expect(normalizeGachaEmptyStreak(Number.NaN)).toBe(0);
    expect(normalizeGachaEmptyStreak(2.9)).toBe(2);
  });

  it("rejects a malformed fallback at runtime", () => {
    expect(() =>
      assertGachaOutcome({ kind: "miss", pityCharacterId: "not-a-character" }),
    ).toThrow("Invalid gacha outcome.");
  });
});

describe("duplicate refund", () => {
  it("refunds a fixed amount only for a character already owned", () => {
    expect(GACHA_DUPLICATE_REFUND).toBe(20);
    const first = applyGachaAttempt(createEmptyGachaSave(), {
      kind: "character",
      characterId: "kuromi",
    });
    expect(first.result).not.toHaveProperty("refundedCoins");

    const second = applyGachaAttempt(first.save, {
      kind: "character",
      characterId: "kuromi",
    });
    expect(second.result).toMatchObject({
      isNew: false,
      ownedCount: 2,
      refundedCoins: GACHA_DUPLICATE_REFUND,
    });

    const miss = applyGachaAttempt(first.save, { kind: "miss" });
    expect(miss.result).not.toHaveProperty("refundedCoins");
  });
});
