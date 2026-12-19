/**
 * 鍵盤焦點框。掛在每個畫面（與彈出面板）的最外層，裡面所有按鈕、滑桿用
 * 鍵盤走到時都會有同一圈看得見的框——不用在三十幾顆按鈕上各寫一次，
 * 之後新增的按鈕也不會漏。只在 :focus-visible 出現，滑鼠與手指點不會有。
 */
export const FOCUS_RING_SCOPE =
  "[&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-[#c2185b] [&_input:focus-visible]:outline-2 [&_input:focus-visible]:outline-offset-2 [&_input:focus-visible]:outline-[#c2185b]";
