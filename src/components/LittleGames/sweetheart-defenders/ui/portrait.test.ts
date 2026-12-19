import { describe, expect, it } from "vitest";
import { SLOT_RADIUS, WIDTH } from "../constants";
import { MIN_SLOT_CSS_PX, isCrampedPortrait, slotCssPx } from "./portrait";

describe("portrait phone detection", () => {
  it("measures the on-screen slot size from the stage scale", () => {
    expect(slotCssPx(1)).toBe(SLOT_RADIUS * 2);
    expect(slotCssPx(0.5)).toBe(SLOT_RADIUS);
  });

  it("flags a narrow portrait phone where slots are too small to tap", () => {
    // 375px 寬的手機直放：畫布縮到約 0.29 倍，塔位只剩十幾 px。
    const scale = 375 / WIDTH;
    expect(slotCssPx(scale)).toBeLessThan(MIN_SLOT_CSS_PX);
    expect(
      isCrampedPortrait({ scale, viewportWidth: 375, viewportHeight: 667 }),
    ).toBe(true);
  });

  it("leaves landscape alone even when the stage is small", () => {
    expect(
      isCrampedPortrait({ scale: 0.3, viewportWidth: 667, viewportHeight: 375 }),
    ).toBe(false);
  });

  it("leaves a portrait tablet alone", () => {
    expect(
      isCrampedPortrait({
        scale: 768 / WIDTH,
        viewportWidth: 768,
        viewportHeight: 1024,
      }),
    ).toBe(false);
  });

  it("ignores a stage that has not been measured yet", () => {
    expect(
      isCrampedPortrait({ scale: 0, viewportWidth: 375, viewportHeight: 667 }),
    ).toBe(false);
  });
});
