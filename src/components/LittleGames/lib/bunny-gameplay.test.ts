import { describe, expect, it } from "vitest";
import {
  PLATFORM_SPAWN_AHEAD,
  applyCritterKnockback,
  clampGapRangeToReachable,
  compensatePausedTimers,
  getJumpApex,
  getMaxReachableGap,
  getNextPlatformY,
  getParticleAlpha,
  isPlatformBelowView,
  needsPlatformAhead,
  createPlatformRescuePosition,
  createShieldFallbackPosition,
  getBunnyScoreSummary,
  getPowerupIndicatorY,
  positiveModulo,
  resolvePlatformRescuePosition,
  shouldKeepGust,
} from "./bunny-gameplay";
import { GAME_CONFIG } from "./constants";
import { getGapRangeWithScale } from "./game-objects";
import {
  PlatformType,
  PowerupType,
  type Platform,
  type Player,
} from "./types";

const createPlayer = (overrides: Partial<Player> = {}): Player => ({
  x: 200,
  y: 300,
  width: 48,
  height: 48,
  velocity: { x: 0, y: 0 },
  onGround: false,
  ...overrides,
});

const createPlatform = (overrides: Partial<Platform> = {}): Platform => ({
  id: "safe-platform",
  x: 180,
  y: 420,
  width: 90,
  height: 18,
  velocity: { x: 0, y: 0 },
  type: PlatformType.Static,
  ...overrides,
});

describe("Bunny Jumper gameplay helpers", () => {
  it("wraps left-moving gust arrows into the canvas range", () => {
    const wrappedX = positiveModulo(-1_200, 540) - 30;

    expect(wrappedX).toBe(390);
    expect(wrappedX).toBeGreaterThanOrEqual(-30);
    expect(wrappedX).toBeLessThan(510);
  });

  it("keeps upcoming gusts while removing only bands below the camera", () => {
    expect(shouldKeepGust(-1_200, 0)).toBe(true);
    expect(shouldKeepGust(-240, 0)).toBe(true);
    expect(shouldKeepGust(921, 0)).toBe(false);
  });

  it("extends powerup and combo timers by the paused duration", () => {
    const activePowerups = new Map<PowerupType, number>([
      [PowerupType.Flight, 5_000],
      [PowerupType.Shield, -1],
    ]);

    const comboTime = compensatePausedTimers(activePowerups, 1_000, 3_000);

    expect(activePowerups.get(PowerupType.Flight)).toBe(8_000);
    expect(activePowerups.get(PowerupType.Shield)).toBe(-1);
    expect(comboTime).toBe(4_000);
  });

  it("applies side-hit knockback to position immediately", () => {
    const player = createPlayer();

    applyCritterKnockback(player, 220, 0.1);

    expect(player.velocity.x).toBe(-180);
    expect(player.x).toBe(182);
  });

  it("captures a rescue checkpoint supported by the last landed platform", () => {
    const player = createPlayer({ x: 250, y: 300 });
    const platform = createPlatform();

    const checkpoint = createPlatformRescuePosition(player, platform, -40);

    expect(checkpoint.platformId).toBe(platform.id);
    expect(checkpoint.y + player.height).toBe(platform.y);
    expect(checkpoint.x).toBeGreaterThanOrEqual(platform.x);
    expect(checkpoint.x + player.width).toBeLessThanOrEqual(
      platform.x + platform.width,
    );
    expect(checkpoint.y).not.toBe(player.y);
    expect(checkpoint.cameraY).toBe(-40);
  });

  it("re-resolves a checkpoint onto a moving platform before rescue", () => {
    const player = createPlayer();
    const platform = createPlatform();
    const checkpoint = createPlatformRescuePosition(player, platform, -40);
    platform.x = 300;

    const resolved = resolvePlatformRescuePosition(
      checkpoint,
      [platform],
      player,
    );

    expect(resolved).not.toBeNull();
    expect(resolved!.x).toBeGreaterThanOrEqual(platform.x);
    expect(resolved!.y + player.height).toBe(platform.y);
  });

  it("marks the on-screen shield fallback as unsupported", () => {
    const player = createPlayer({ x: 460, y: 760 });

    expect(createShieldFallbackPosition(player, 0)).toEqual({
      x: 432,
      y: 480,
      cameraY: 0,
      platformId: null,
    });
  });

  it("places powerup indicators below a visible combo banner", () => {
    const comboBottom = 15 + 70 + 32;
    const indicatorTop = getPowerupIndicatorY(true) - 18;

    expect(indicatorTop).toBeGreaterThan(comboBottom);
    expect(getPowerupIndicatorY(false)).toBe(90);
  });

  it("shows collected gem count while keeping combo points in total score", () => {
    const summary = getBunnyScoreSummary(1_200, 750, 5);

    expect(summary).toEqual({ totalScore: 1_950, gemCount: 5 });
    expect(summary.gemCount).not.toBe(750);
  });
});

describe("Bunny Jumper platform spacing", () => {
  it("derives the jump apex from the real jump constants", () => {
    expect(getJumpApex()).toBeCloseTo(
      GAME_CONFIG.JUMP_FORCE ** 2 / (2 * GAME_CONFIG.GRAVITY),
    );
    expect(getMaxReachableGap()).toBeLessThanOrEqual(getJumpApex() * 0.75);
    expect(getMaxReachableGap()).toBeGreaterThan(
      GAME_CONFIG.DIFFICULTY.HARD.GAP_Y.MAX,
    );
  });

  it("keeps every gap reachable at the widest slider on the hard tier", () => {
    const hardest = getGapRangeWithScale(10_000, 1.6);
    expect(hardest.max).toBeGreaterThan(getMaxReachableGap());

    const clamped = clampGapRangeToReachable(hardest);
    expect(clamped.max).toBe(getMaxReachableGap());
    expect(clamped.min).toBeLessThanOrEqual(clamped.max);
    expect(clamped.min).toBe(hardest.min);
  });

  it("leaves an already reachable range untouched", () => {
    expect(clampGapRangeToReachable({ min: 70, max: 110 })).toEqual({
      min: 70,
      max: 110,
    });
  });

  it("collapses a range that lies entirely beyond reach", () => {
    const max = getMaxReachableGap();
    expect(clampGapRangeToReachable({ min: 900, max: 1200 })).toEqual({
      min: max,
      max,
    });
  });

  it("stacks the next platform above the highest one, not the camera", () => {
    const platforms = [
      createPlatform({ id: "a", y: 400 }),
      createPlatform({ id: "b", y: -900 }),
      createPlatform({ id: "c", y: 100 }),
    ];
    const range = { min: 80, max: 120 };

    // cameraY is far below the highest platform: it must not matter.
    expect(getNextPlatformY(platforms, 0, range, () => 0)).toBe(-980);
    expect(getNextPlatformY(platforms, 0, range, () => 0.999999)).toBe(-1020);
    expect(getNextPlatformY(platforms, -5000, range, () => 0)).toBe(-980);
  });

  it("never places a platform farther than the reachable gap", () => {
    const platforms = [createPlatform({ y: 0 })];
    const y = getNextPlatformY(
      platforms,
      0,
      { min: 400, max: 500 },
      () => 0.999999,
    );
    expect(-y).toBe(getMaxReachableGap());
  });

  it("restarts from the bottom of the view when no platform is left", () => {
    const y = getNextPlatformY([], -300, { min: 100, max: 100 }, () => 0);
    expect(y).toBe(-300 + GAME_CONFIG.HEIGHT - 100);
  });

  it("recycles only platforms that scrolled past the bottom buffer", () => {
    expect(isPlatformBelowView(GAME_CONFIG.HEIGHT + 50, 0)).toBe(false);
    expect(isPlatformBelowView(GAME_CONFIG.HEIGHT + 51, 0)).toBe(true);
    expect(isPlatformBelowView(100, -1000)).toBe(true);
  });

  it("asks for platforms until they reach past the top of the view", () => {
    const cameraY = -2000;
    expect(needsPlatformAhead([], cameraY)).toBe(true);
    expect(
      needsPlatformAhead([createPlatform({ y: cameraY + 10 })], cameraY),
    ).toBe(true);
    expect(
      needsPlatformAhead(
        [createPlatform({ y: cameraY - PLATFORM_SPAWN_AHEAD })],
        cameraY,
      ),
    ).toBe(true);
    expect(
      needsPlatformAhead(
        [createPlatform({ y: cameraY - PLATFORM_SPAWN_AHEAD - 1 })],
        cameraY,
      ),
    ).toBe(false);
  });

  it("holds the configured spacing while climbing and never shows empty sky", () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    for (const gapScale of [1, 1.25, 1.6]) {
      const range = getGapRangeWithScale(10_000, gapScale);
      const reachable = clampGapRangeToReachable(range);
      let platforms: Platform[] = [
        createPlatform({ id: "start", y: GAME_CONFIG.HEIGHT - 80 }),
      ];
      const gaps: number[] = [];

      for (let cameraY = 0; cameraY > -20_000; cameraY -= 37) {
        platforms = platforms.filter(
          (platform) => !isPlatformBelowView(platform.y, cameraY),
        );
        while (needsPlatformAhead(platforms, cameraY)) {
          const top = Math.min(...platforms.map((platform) => platform.y));
          const y = getNextPlatformY(platforms, cameraY, range, random);
          gaps.push(top - y);
          platforms.push(createPlatform({ id: `p${gaps.length}`, y }));
        }
        // Something is always already waiting above the visible area.
        expect(
          Math.min(...platforms.map((platform) => platform.y)),
        ).toBeLessThan(cameraY);
      }

      const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(reachable.min);
      expect(Math.max(...gaps)).toBeLessThanOrEqual(getMaxReachableGap());
      expect(mean).toBeGreaterThan(reachable.min);
      expect(mean).toBeLessThan(reachable.max);
    }
  });
});

describe("getParticleAlpha", () => {
  it("clamps particles that start with more life than their max life", () => {
    expect(getParticleAlpha(1, 0.8)).toBe(1);
    expect(getParticleAlpha(0.4, 0.8)).toBeCloseTo(0.5);
    expect(getParticleAlpha(-0.1, 0.8)).toBe(0);
    expect(getParticleAlpha(1, 0)).toBe(0);
  });
});
