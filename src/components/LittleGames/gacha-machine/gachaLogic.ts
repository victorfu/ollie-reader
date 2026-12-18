import type {
  AppliedGachaAttempt,
  GachaCharacterId,
  GachaOutcome,
  GachaPhase,
  GachaSaveV1,
} from "./gachaTypes";
import {
  GACHA_CHARACTER_IDS,
  isGachaCharacterId,
} from "./gachaTypes";
import { DEFAULT_GACHA_MISS_RATE_PERCENT } from "../../../services/gachaPreferences";

export type GachaRng = () => number;

export const DEFAULT_MISS_RATE = DEFAULT_GACHA_MISS_RATE_PERCENT / 100;

/** 每抽一次消耗的代幣（在「單字大冒險」/games/spirit 闖關賺取） */
export const GACHA_DRAW_COST = 50;

/** 連續抽到這麼多顆空膠囊後，下一抽保證有角色（保底） */
export const GACHA_PITY_EMPTY_STREAK = 2;

/** 抽到已擁有的角色時，同一筆交易退還的代幣 */
export const GACHA_DUPLICATE_REFUND = 20;

export const EMPTY_GACHA_SAVE: GachaSaveV1 = Object.freeze({
  schemaVersion: 1,
  resetVersion: 0,
  totalDraws: 0,
  ownedCounts: Object.freeze({}),
});

const PHASE_TRANSITIONS: Record<GachaPhase, readonly GachaPhase[]> = {
  idle: ["coinInserted"],
  coinInserted: ["turning", "idle"],
  turning: ["capsuleReady", "idle"],
  capsuleReady: ["revealed", "idle"],
  revealed: ["idle"],
};

function toNonNegativeInteger(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createEmptyGachaSave(): GachaSaveV1 {
  return {
    schemaVersion: 1,
    resetVersion: 0,
    totalDraws: 0,
    ownedCounts: {},
  };
}

export function normalizeGachaSave(value: unknown): GachaSaveV1 {
  if (!isRecord(value)) return createEmptyGachaSave();

  const ownedCounts: Partial<Record<GachaCharacterId, number>> = {};
  const rawOwnedCounts = isRecord(value.ownedCounts) ? value.ownedCounts : {};
  const rawUnknownOwnedCounts = isRecord(value.unknownOwnedCounts)
    ? value.unknownOwnedCounts
    : {};
  const unknownOwnedCounts: Record<string, number> = {};
  let knownOwnedTotal = 0;

  for (const characterId of GACHA_CHARACTER_IDS) {
    const count = Math.max(
      toNonNegativeInteger(rawOwnedCounts[characterId]),
      toNonNegativeInteger(rawUnknownOwnedCounts[characterId]),
    );
    if (count > 0) {
      ownedCounts[characterId] = count;
      knownOwnedTotal += count;
    }
  }

  for (const source of [rawOwnedCounts, rawUnknownOwnedCounts]) {
    for (const [characterId, rawCount] of Object.entries(source)) {
      if (isGachaCharacterId(characterId)) continue;
      const count = toNonNegativeInteger(rawCount);
      const previousCount = Object.prototype.hasOwnProperty.call(
        unknownOwnedCounts,
        characterId,
      )
        ? unknownOwnedCounts[characterId]
        : 0;
      if (count > previousCount) {
        Object.defineProperty(unknownOwnedCounts, characterId, {
          configurable: true,
          enumerable: true,
          writable: true,
          value: count,
        });
      }
    }
  }

  const unknownOwnedTotal = Object.values(unknownOwnedCounts).reduce(
    (total, count) => total + count,
    0,
  );

  return {
    schemaVersion: 1,
    resetVersion: toNonNegativeInteger(value.resetVersion),
    totalDraws: Math.max(
      toNonNegativeInteger(value.totalDraws),
      knownOwnedTotal + unknownOwnedTotal,
    ),
    ownedCounts,
    ...(unknownOwnedTotal > 0 ? { unknownOwnedCounts } : {}),
  };
}

export function assertGachaOutcome(
  outcome: unknown,
): asserts outcome is GachaOutcome {
  if (!isRecord(outcome)) {
    throw new Error("Invalid gacha outcome.");
  }
  if (outcome.kind === "miss") {
    if (
      outcome.pityCharacterId === undefined ||
      isGachaCharacterId(outcome.pityCharacterId)
    ) {
      return;
    }
    throw new Error("Invalid gacha outcome.");
  }
  if (
    outcome.kind === "character"
    && isGachaCharacterId(outcome.characterId)
  ) {
    return;
  }
  throw new Error("Invalid gacha outcome.");
}

export function pickGachaOutcome(
  rng: GachaRng = Math.random,
  missRate: number = DEFAULT_MISS_RATE,
): GachaOutcome {
  if (!Number.isFinite(missRate) || missRate < 0 || missRate > 1) {
    throw new RangeError("Gacha miss rate must be in the range [0, 1].");
  }

  const roll = rng();
  if (!Number.isFinite(roll) || roll < 0 || roll >= 1) {
    throw new RangeError("Gacha RNG must return a number in the range [0, 1).");
  }

  if (roll < missRate) return { kind: "miss" };

  const hitRoll = (roll - missRate) / (1 - missRate);
  const characterIndex = Math.min(
    GACHA_CHARACTER_IDS.length - 1,
    Math.floor(hitRoll * GACHA_CHARACTER_IDS.length),
  );
  return {
    kind: "character",
    characterId: GACHA_CHARACTER_IDS[characterIndex],
  };
}

/**
 * Picks a pull for the machine. A miss also carries the character the player
 * receives if the empty-streak pity turns out to apply; a 100% miss rate means
 * wins are deliberately disabled, so no fallback is offered.
 */
export function pickGachaPull(
  rng: GachaRng = Math.random,
  missRate: number = DEFAULT_MISS_RATE,
): GachaOutcome {
  const outcome = pickGachaOutcome(rng, missRate);
  if (outcome.kind !== "miss" || missRate >= 1) return outcome;
  const fallback = pickGachaOutcome(rng, 0);
  return fallback.kind === "character"
    ? { kind: "miss", pityCharacterId: fallback.characterId }
    : outcome;
}

/** Stored consecutive-empty count; documents written before pity have none. */
export function normalizeGachaEmptyStreak(value: unknown): number {
  return toNonNegativeInteger(value);
}

/**
 * Applies the pity rule using the streak read inside the pull transaction:
 * after GACHA_PITY_EMPTY_STREAK straight empties, a miss becomes its fallback.
 */
export function resolveGachaOutcome(
  outcome: GachaOutcome,
  emptyStreak: number,
): GachaOutcome {
  assertGachaOutcome(outcome);
  if (outcome.kind === "character") {
    return { kind: "character", characterId: outcome.characterId };
  }
  if (
    outcome.pityCharacterId !== undefined &&
    normalizeGachaEmptyStreak(emptyStreak) >= GACHA_PITY_EMPTY_STREAK
  ) {
    return { kind: "character", characterId: outcome.pityCharacterId };
  }
  return { kind: "miss" };
}

/** The streak to store after a pull that resolved to `resolved`. */
export function nextGachaEmptyStreak(
  emptyStreak: number,
  resolved: GachaOutcome,
): number {
  return resolved.kind === "miss"
    ? normalizeGachaEmptyStreak(emptyStreak) + 1
    : 0;
}

/**
 * Duplicate refund recorded on a stored character result. Receipts written
 * before refunds existed have none; a first meeting is never refunded.
 */
export function parseGachaRefundedCoins(
  result: Record<string, unknown>,
): number {
  const refundedCoins = result.refundedCoins;
  return result.isNew === false &&
    typeof refundedCoins === "number" &&
    Number.isSafeInteger(refundedCoins) &&
    refundedCoins > 0
    ? refundedCoins
    : 0;
}

export function canTransitionGachaPhase(
  from: GachaPhase,
  to: GachaPhase,
): boolean {
  return PHASE_TRANSITIONS[from].includes(to);
}

export function transitionGachaPhase(
  from: GachaPhase,
  to: GachaPhase,
): GachaPhase {
  if (!canTransitionGachaPhase(from, to)) {
    throw new Error(`Invalid gacha phase transition: ${from} -> ${to}`);
  }
  return to;
}

export function applyGachaAttempt(
  save: GachaSaveV1,
  outcome: GachaOutcome,
): AppliedGachaAttempt {
  assertGachaOutcome(outcome);

  const normalized = normalizeGachaSave(save);
  const totalDraws = normalized.totalDraws + 1;

  if (outcome.kind === "miss") {
    return {
      save: {
        ...normalized,
        totalDraws,
      },
      result: {
        kind: "miss",
        totalDraws,
      },
    };
  }

  const previousCount = normalized.ownedCounts[outcome.characterId] ?? 0;
  const ownedCount = previousCount + 1;
  const nextSave: GachaSaveV1 = {
    ...normalized,
    totalDraws,
    ownedCounts: {
      ...normalized.ownedCounts,
      [outcome.characterId]: ownedCount,
    },
  };

  return {
    save: nextSave,
    result: {
      kind: "character",
      characterId: outcome.characterId,
      isNew: previousCount === 0,
      ownedCount,
      totalDraws,
      ...(previousCount > 0 ? { refundedCoins: GACHA_DUPLICATE_REFUND } : {}),
    },
  };
}
