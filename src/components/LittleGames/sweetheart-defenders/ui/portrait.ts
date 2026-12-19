import { SLOT_RADIUS } from "../constants";

/**
 * 塔位在螢幕上至少要這麼大（CSS px）才點得到。低於這個數字，手指一按會同時
 * 蓋住好幾個塔位——375px 寬的手機直放時畫布只有 0.29 倍，塔位剩 16px。
 */
export const MIN_SLOT_CSS_PX = 28;

/** 畫布縮放成 scale 倍時，一個塔位在螢幕上的直徑。 */
export function slotCssPx(scale: number): number {
  return SLOT_RADIUS * 2 * scale;
}

/**
 * 是不是「直放、而且小到塔位點不到」。
 *
 * 只在直放時才算：橫放還是太小的話，轉裝置也救不了，提示只會擋路。
 * scale 是 0 表示畫布還沒量過（或在沒有版面的測試環境），不下判斷。
 */
export function isCrampedPortrait({
  scale,
  viewportWidth,
  viewportHeight,
}: {
  scale: number;
  viewportWidth: number;
  viewportHeight: number;
}): boolean {
  if (scale <= 0) return false;
  if (viewportHeight <= viewportWidth) return false;
  return slotCssPx(scale) < MIN_SLOT_CSS_PX;
}
