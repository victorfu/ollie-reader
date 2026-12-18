import { GAME_CONFIG } from "./constants";
import { clamp } from "./game-utils";
import type { Platform, Player, PowerupType } from "./types";

export type BunnyRescuePosition = {
  x: number;
  y: number;
  cameraY: number;
  platformId: string | null;
};

/**
 * JavaScript's remainder keeps the sign of the dividend. Canvas animations
 * need a true modulo so left-moving arrows wrap back onto the stage.
 */
export function positiveModulo(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}

/** Keep upcoming gusts; only discard bands that have already fallen below view. */
export function shouldKeepGust(gustY: number, cameraY: number): boolean {
  return gustY <= cameraY + GAME_CONFIG.HEIGHT + 120;
}

/**
 * Move wall-clock deadlines forward by the time gameplay was paused. The
 * returned combo timestamp is adjusted with the same game-time semantics.
 */
export function compensatePausedTimers(
  activePowerups: Map<PowerupType, number>,
  lastComboTime: number,
  pausedMs: number,
): number {
  if (!Number.isFinite(pausedMs) || pausedMs <= 0) return lastComboTime;

  activePowerups.forEach((endTime, type) => {
    if (endTime > 0 && Number.isFinite(endTime)) {
      activePowerups.set(type, endTime + pausedMs);
    }
  });

  return Number.isFinite(lastComboTime)
    ? lastComboTime + pausedMs
    : lastComboTime;
}

/** Apply the critter hit immediately so it cannot be overwritten next frame. */
export function applyCritterKnockback(
  player: Player,
  critterX: number,
  deltaTime: number,
): void {
  const direction = player.x < critterX ? -1 : 1;
  player.velocity.x = direction * GAME_CONFIG.CRITTER.KNOCKBACK;
  player.x = clamp(
    player.x + player.velocity.x * deltaTime,
    0,
    GAME_CONFIG.WIDTH - player.width,
  );
}

/** Capture a checkpoint whose feet are supported by a platform. */
export function createPlatformRescuePosition(
  player: Player,
  platform: Platform,
  cameraY: number,
): BunnyRescuePosition {
  const minSupportedX = platform.x;
  const maxSupportedX = platform.x + platform.width - player.width;
  const supportedX =
    maxSupportedX >= minSupportedX
      ? clamp(player.x, minSupportedX, maxSupportedX)
      : platform.x + (platform.width - player.width) / 2;

  return {
    x: clamp(supportedX, 0, GAME_CONFIG.WIDTH - player.width),
    y: platform.y - player.height,
    cameraY,
    platformId: platform.id,
  };
}

/**
 * Resolve a stored checkpoint against the current platform positions. Moving
 * platforms can shift after capture, while recycled or broken platforms need
 * a nearby live platform instead.
 */
export function resolvePlatformRescuePosition(
  checkpoint: BunnyRescuePosition,
  platforms: Platform[],
  player: Player,
): BunnyRescuePosition | null {
  const usablePlatforms = platforms.filter(
    (platform) =>
      !platform.isBreaking &&
      platform.x + platform.width > 0 &&
      platform.x < GAME_CONFIG.WIDTH,
  );
  const capturedPlatform = checkpoint.platformId
    ? usablePlatforms.find((platform) => platform.id === checkpoint.platformId)
    : undefined;
  const platform =
    capturedPlatform ??
    usablePlatforms.reduce<Platform | null>((closest, candidate) => {
      if (!closest) return candidate;
      return Math.abs(candidate.y - checkpoint.y) <
        Math.abs(closest.y - checkpoint.y)
        ? candidate
        : closest;
    }, null);

  if (!platform) return null;
  return createPlatformRescuePosition(
    { ...player, x: checkpoint.x },
    platform,
    checkpoint.cameraY,
  );
}

/** Last-resort on-screen point for malformed state with no platform checkpoint. */
export function createShieldFallbackPosition(
  player: Player,
  cameraY: number,
): BunnyRescuePosition {
  return {
    x: clamp(player.x, 0, GAME_CONFIG.WIDTH - player.width),
    y: Math.min(player.y, cameraY + GAME_CONFIG.HEIGHT * 0.6),
    cameraY,
    platformId: null,
  };
}

export function getPowerupIndicatorY(comboVisible: boolean): number {
  return comboVisible ? 145 : 90;
}

export function getBunnyScoreSummary(
  heightScore: number,
  carrotScore: number,
  carrotCount: number,
): { totalScore: number; gemCount: number } {
  return {
    totalScore: heightScore + carrotScore,
    gemCount: carrotCount,
  };
}

type GapRange = { min: number; max: number };

/** Share of the jump apex a gap may use, leaving room to land on top. */
const REACHABLE_GAP_RATIO = 0.75;
/** Platforms are recycled once they are this far below the visible area. */
const PLATFORM_RECYCLE_MARGIN = 50;
/**
 * Keep platforms generated this far above the top of the view, so a platform
 * (and the gem, power-up or gust that rides on it) exists before it scrolls in.
 */
export const PLATFORM_SPAWN_AHEAD = 200;

/** Height of a normal jump: v² / 2g. */
export function getJumpApex(): number {
  return GAME_CONFIG.JUMP_FORCE ** 2 / (2 * GAME_CONFIG.GRAVITY);
}

/** Largest vertical gap a normal jump clears with a safety margin. */
export function getMaxReachableGap(): number {
  return Math.floor(getJumpApex() * REACHABLE_GAP_RATIO);
}

/** Cap a gap range so even the widest setting stays climbable. */
export function clampGapRangeToReachable(range: GapRange): GapRange {
  const max = Math.min(range.max, getMaxReachableGap());
  return { min: Math.min(range.min, max), max };
}

export function isPlatformBelowView(platformY: number, cameraY: number): boolean {
  return platformY > cameraY + GAME_CONFIG.HEIGHT + PLATFORM_RECYCLE_MARGIN;
}

function getHighestPlatformY(
  platforms: readonly Pick<Platform, "y">[],
): number | null {
  let highest: number | null = null;
  for (const platform of platforms) {
    if (highest === null || platform.y < highest) highest = platform.y;
  }
  return highest;
}

/** True while the stack of platforms does not yet reach past the view top. */
export function needsPlatformAhead(
  platforms: readonly Pick<Platform, "y">[],
  cameraY: number,
): boolean {
  const highest = getHighestPlatformY(platforms);
  return highest === null || highest >= cameraY - PLATFORM_SPAWN_AHEAD;
}

/**
 * Y for the next platform: one gap above the highest existing platform. Using
 * the camera as the base instead packs every platform into one screen and
 * makes the spacing ignore both the difficulty tier and the spacing slider.
 */
export function getNextPlatformY(
  platforms: readonly Pick<Platform, "y">[],
  cameraY: number,
  gapRange: GapRange,
  random: () => number = Math.random,
): number {
  const { min, max } = clampGapRangeToReachable(gapRange);
  const gap = min + Math.floor(random() * (max - min + 1));
  const baseY = getHighestPlatformY(platforms) ?? cameraY + GAME_CONFIG.HEIGHT;
  return baseY - gap;
}

/** Particles can start with more life than maxLife; keep alpha drawable. */
export function getParticleAlpha(life: number, maxLife: number): number {
  if (!(maxLife > 0)) return 0;
  return clamp(life / maxLife, 0, 1);
}
