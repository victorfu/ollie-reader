import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/**
 * 對話框的鍵盤焦點：開的時候帶進來、Tab 只在裡面繞、關掉還給原本的元素。
 *
 * 遊戲的對話框是疊在畫布上的一層 div（不是原生 <dialog>：結算與離開確認要
 * 留在戰鬥畫面的堆疊層級裡），所以瀏覽器不會自動幫忙把焦點關在裡面。
 *
 * 把回傳的 ref 掛在對話框容器上，容器本身加 `tabIndex={-1}`——裡面暫時沒有
 * 可按的東西時（例如結算中按鈕全部鎖住），焦點才有地方待。
 */
export function useFocusTrap<T extends HTMLElement>(): RefObject<T | null> {
  const containerRef = useRef<T>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const focusable = () =>
      [...container.querySelectorAll<HTMLElement>(FOCUSABLE)];

    // autoFocus 之類已經把焦點放進來的話就尊重它。
    if (!container.contains(document.activeElement)) {
      (focusable()[0] ?? container).focus();
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;

      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const outside = !container.contains(active);

      if (event.shiftKey && (active === first || active === container || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  return containerRef;
}
