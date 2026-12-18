import { MUSHROOM_CONFIG } from "../lib/constants";
import {
  getLocalStorageItem,
  scheduleStorageConvergence,
  setLocalStorageItem,
} from "../lib/game-utils";
import type { MushroomSettings } from "../lib/types";
import { LEVEL_COUNT } from "./levels";
import type { MushroomProgress } from "./types";

export function loadMushroomSettings(): MushroomSettings {
  const stored = getLocalStorageItem(MUSHROOM_CONFIG.SETTINGS_KEY);
  if (stored) {
    try {
      return normalizeMushroomSettings(JSON.parse(stored));
    } catch {
      // Ignore malformed settings and keep the playable defaults.
    }
  }
  return { ...MUSHROOM_CONFIG.DEFAULT_SETTINGS };
}

// Ranges offered by the settings screen; anything else is corrupt or stale.
const SETTING_RANGES = {
  difficultyScale: [0.7, 1.5],
  enemyMultiplier: [1, 2],
  powerupFrequency: [0.5, 2],
} as const;

function normalizeMushroomSettings(value: unknown): MushroomSettings {
  const defaults = MUSHROOM_CONFIG.DEFAULT_SETTINGS;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ...defaults };
  }
  const raw = value as Record<string, unknown>;
  const numberSetting = (key: keyof typeof SETTING_RANGES) => {
    const candidate = raw[key];
    if (typeof candidate !== "number" || !Number.isFinite(candidate)) {
      return defaults[key];
    }
    const [min, max] = SETTING_RANGES[key];
    return Math.max(min, Math.min(max, candidate));
  };
  return {
    difficultyScale: numberSetting("difficultyScale"),
    enemyMultiplier: numberSetting("enemyMultiplier"),
    powerupFrequency: numberSetting("powerupFrequency"),
    enableParticles:
      typeof raw.enableParticles === "boolean"
        ? raw.enableParticles
        : defaults.enableParticles,
  };
}

export function saveMushroomSettings(settings: MushroomSettings): boolean {
  return setLocalStorageItem(
    MUSHROOM_CONFIG.SETTINGS_KEY,
    JSON.stringify(settings),
  );
}

function normalizeMushroomProgress(
  progress: Partial<MushroomProgress> | null | undefined,
): MushroomProgress {
  // Stored JSON is untrusted: a non-numeric value must not become NaN.
  const rawHighest: unknown = progress?.highestUnlocked;
  const highest =
    typeof rawHighest === "number" && Number.isFinite(rawHighest)
      ? rawHighest
      : 0;
  return {
    version: 1,
    highestUnlocked: Math.max(
      0,
      Math.min(LEVEL_COUNT - 1, Math.floor(highest)),
    ),
    tutorialDone: Boolean(progress?.tutorialDone),
  };
}

export function mergeMushroomProgress(
  left: Partial<MushroomProgress>,
  right: Partial<MushroomProgress>,
): MushroomProgress {
  const normalizedLeft = normalizeMushroomProgress(left);
  const normalizedRight = normalizeMushroomProgress(right);
  return {
    version: 1,
    highestUnlocked: Math.max(
      normalizedLeft.highestUnlocked,
      normalizedRight.highestUnlocked,
    ),
    tutorialDone:
      normalizedLeft.tutorialDone || normalizedRight.tutorialDone,
  };
}

export function loadMushroomProgress(): MushroomProgress {
  const stored = getLocalStorageItem(MUSHROOM_CONFIG.PROGRESS_KEY);
  if (stored) {
    try {
      return normalizeMushroomProgress(
        JSON.parse(stored) as Partial<MushroomProgress>,
      );
    } catch {
      // Ignore malformed progress and start from a safe first-level state.
    }
  }
  return normalizeMushroomProgress({});
}

export function saveMushroomProgress(
  progress: MushroomProgress,
): MushroomProgress {
  const merged = mergeMushroomProgress(loadMushroomProgress(), progress);
  setLocalStorageItem(MUSHROOM_CONFIG.PROGRESS_KEY, JSON.stringify(merged));
  scheduleStorageConvergence(MUSHROOM_CONFIG.PROGRESS_KEY, () => {
    const converged = mergeMushroomProgress(
      loadMushroomProgress(),
      progress,
    );
    setLocalStorageItem(
      MUSHROOM_CONFIG.PROGRESS_KEY,
      JSON.stringify(converged),
    );
  });
  return merged;
}
