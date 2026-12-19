import { HEIGHT, WIDTH } from "../constants";

/**
 * 靜態圖層的快取。
 *
 * 地板、格線、路面、不會動的裝飾、入口與終點的標記、地形區的底——這些在一場
 * 戰鬥裡從頭到尾不會變，卻佔了每一幀大半的繪製指令。這裡把它們畫到一張
 * 離屏畫布上，之後每幀只要一次 drawImage 貼上去。
 *
 * 只有三種情況會重畫：換了關卡、畫布的實際像素尺寸變了（視窗縮放，或
 * devicePixelRatio 改變——兩者都會反映在 canvas.width / height 上）、
 * 或呼叫端明確要求 invalidate()。
 */

export type LayerSurface = {
  canvas: CanvasImageSource;
  ctx: CanvasRenderingContext2D;
};

/** 建一張 width × height 像素的離屏畫布；環境不支援就回傳 null。 */
export type CreateSurface = (
  width: number,
  height: number,
) => LayerSurface | null;

export type StaticLayerCache = {
  /**
   * 把靜態圖層畫到 `ctx` 上。
   *
   * `key` 是「這張圖層屬於誰」（通常是 CompiledLevel 物件本身，用參考比對）。
   * 快取命中就只貼圖；沒命中才呼叫 `paint` 重畫。建不出離屏畫布時退回每幀
   * 直接把 `paint` 畫在 `ctx` 上——畫面一樣，只是沒省到。
   *
   * `paint` 收到的第二個參數就是 `key`：呼叫端可以傳一個模組層級的函式進來，
   * 不必為了帶關卡資料而每幀建立一個新的閉包。
   */
  draw<Key extends object>(
    ctx: CanvasRenderingContext2D,
    key: Key,
    paint: (target: CanvasRenderingContext2D, key: Key) => void,
  ): void;
  /** 丟掉快取，下一幀重畫。 */
  invalidate(): void;
  /** 到目前為止重畫了幾次（測試與除錯用）。 */
  readonly builds: number;
};

/**
 * 預設的離屏畫布。
 *
 * jsdom 的 canvas 沒有 2D context（getContext 回傳 null），那種環境就回傳
 * null，讓呼叫端退回直接繪製。
 */
export const createDomSurface: CreateSurface = (width, height) => {
  if (typeof document === "undefined") return null;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext("2d");
  } catch {
    ctx = null;
  }
  return ctx ? { canvas, ctx } : null;
};

/** 目標是不是一張真的 <canvas>。測試用的假 context 不是，就不必嘗試快取。 */
function isRealCanvas(canvas: unknown): boolean {
  return (
    typeof HTMLCanvasElement !== "undefined" &&
    canvas instanceof HTMLCanvasElement
  );
}

export function createStaticLayerCache(
  createSurface?: CreateSurface,
): StaticLayerCache {
  let surface: LayerSurface | null = null;
  let cachedKey: object | null = null;
  let cachedWidth = 0;
  let cachedHeight = 0;
  let builds = 0;
  // 建不出離屏畫布的環境不要每幀重試。
  let unsupported = false;

  return {
    draw(ctx, key, paint) {
      const target = ctx.canvas as { width?: number; height?: number } | undefined;
      const width = Math.round(target?.width ?? 0);
      const height = Math.round(target?.height ?? 0);
      // 沒有注入工廠時，只對真的 <canvas> 做快取。
      const factory =
        createSurface ?? (isRealCanvas(target) ? createDomSurface : null);

      if (!factory || unsupported || width <= 0 || height <= 0) {
        paint(ctx, key);
        return;
      }

      const stale =
        surface === null ||
        cachedKey !== key ||
        cachedWidth !== width ||
        cachedHeight !== height;

      if (stale) {
        // 尺寸沒變就沿用同一張畫布，只重畫內容。
        if (surface === null || cachedWidth !== width || cachedHeight !== height) {
          surface = factory(width, height);
        }
        if (surface === null) {
          unsupported = true;
          paint(ctx, key);
          return;
        }

        // 離屏畫布用跟主畫布同樣的「邏輯座標 → 實際像素」比例，貼回去才不會糊。
        surface.ctx.setTransform(width / WIDTH, 0, 0, height / HEIGHT, 0, 0);
        paint(surface.ctx, key);
        cachedKey = key;
        cachedWidth = width;
        cachedHeight = height;
        builds += 1;
      }

      if (surface) ctx.drawImage(surface.canvas, 0, 0, WIDTH, HEIGHT);
    },

    invalidate() {
      cachedKey = null;
    },

    get builds() {
      return builds;
    },
  };
}
