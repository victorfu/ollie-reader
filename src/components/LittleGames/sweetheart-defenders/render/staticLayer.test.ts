import { describe, expect, it, vi } from "vitest";
import { HEIGHT, WIDTH } from "../constants";
import { createRecordingContext } from "./recordingContext";
import { createStaticLayerCache, type CreateSurface } from "./staticLayer";

function setup() {
  const surfaces: ReturnType<typeof createRecordingContext>[] = [];
  const createSurface = vi.fn<CreateSurface>((width, height) => {
    const ctx = createRecordingContext({ width, height });
    surfaces.push(ctx);
    return { canvas: ctx.canvas as unknown as CanvasImageSource, ctx };
  });
  const cache = createStaticLayerCache(createSurface);
  const paint = vi.fn((target: CanvasRenderingContext2D, key: object) => {
    void key;
    target.fillRect(0, 0, WIDTH, HEIGHT);
  });
  return { cache, paint, createSurface, surfaces };
}

describe("static layer cache", () => {
  it("paints once and then only blits on later frames", () => {
    const { cache, paint, createSurface } = setup();
    const ctx = createRecordingContext({ width: 1920, height: 1080 });
    const key = {};

    for (let frame = 0; frame < 5; frame += 1) cache.draw(ctx, key, paint);

    expect(paint).toHaveBeenCalledTimes(1);
    expect(createSurface).toHaveBeenCalledTimes(1);
    expect(cache.builds).toBe(1);
    // 主畫布上每幀只有一筆 drawImage，沒有任何直接畫上去的東西。
    expect(ctx.calls).toEqual(Array(5).fill("drawImage(5)"));
    expect(ctx.argsOf("drawImage")[0].slice(1)).toEqual([0, 0, WIDTH, HEIGHT]);
  });

  it("builds the layer at the target's pixel size with the logical transform", () => {
    const { cache, paint, createSurface, surfaces } = setup();
    cache.draw(createRecordingContext({ width: 2560, height: 1440 }), {}, paint);

    expect(createSurface).toHaveBeenCalledWith(2560, 1440);
    expect(surfaces[0].argsOf("setTransform")[0]).toEqual([2, 0, 0, 2, 0, 0]);
    expect(paint).toHaveBeenCalledWith(surfaces[0], expect.anything());
  });

  it("repaints when the level changes, reusing the same surface", () => {
    const { cache, paint, createSurface } = setup();
    const ctx = createRecordingContext({ width: 1280, height: 720 });
    const first = {};
    const second = {};

    cache.draw(ctx, first, paint);
    cache.draw(ctx, second, paint);
    cache.draw(ctx, second, paint);

    expect(paint).toHaveBeenCalledTimes(2);
    expect(paint.mock.calls[1][1]).toBe(second);
    expect(createSurface).toHaveBeenCalledTimes(1);
  });

  it("rebuilds when the canvas is resized or the device pixel ratio changes", () => {
    const { cache, paint, createSurface } = setup();
    const key = {};
    const canvas = { width: 1280, height: 720 };
    const ctx = createRecordingContext(canvas);

    cache.draw(ctx, key, paint);
    cache.draw(ctx, key, paint);
    expect(cache.builds).toBe(1);

    // 視窗拉大，或同一個視窗被拖到 2x 的螢幕：canvas 的像素尺寸變了。
    canvas.width = 2560;
    canvas.height = 1440;
    cache.draw(ctx, key, paint);
    cache.draw(ctx, key, paint);

    expect(cache.builds).toBe(2);
    expect(createSurface).toHaveBeenLastCalledWith(2560, 1440);
  });

  it("repaints after invalidate()", () => {
    const { cache, paint } = setup();
    const ctx = createRecordingContext({ width: 1280, height: 720 });
    const key = {};

    cache.draw(ctx, key, paint);
    cache.invalidate();
    cache.draw(ctx, key, paint);

    expect(paint).toHaveBeenCalledTimes(2);
  });

  it("falls back to painting directly when no offscreen surface is available", () => {
    const createSurface = vi.fn<CreateSurface>(() => null);
    const cache = createStaticLayerCache(createSurface);
    const ctx = createRecordingContext({ width: 1280, height: 720 });
    const paint = vi.fn((target: CanvasRenderingContext2D) => {
      target.fillRect(0, 0, 1, 1);
    });

    cache.draw(ctx, {}, paint);
    cache.draw(ctx, {}, paint);

    expect(paint).toHaveBeenCalledTimes(2);
    expect(paint).toHaveBeenLastCalledWith(ctx, expect.anything());
    expect(ctx.calls).toEqual(["fillRect(4)", "fillRect(4)"]);
    // 試過一次不行就不要每幀再試。
    expect(createSurface).toHaveBeenCalledTimes(1);
  });

  it("paints directly on a target that is not a real canvas when no factory is injected", () => {
    const cache = createStaticLayerCache();
    const ctx = createRecordingContext({ width: 1280, height: 720 });
    const paint = vi.fn();

    cache.draw(ctx, {}, paint);

    expect(paint).toHaveBeenCalledWith(ctx, expect.anything());
    expect(cache.builds).toBe(0);
  });
});
