import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import {
  clampSidebarWidth,
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
} from "../../hooks/useSidebarWidth";
import { useLanguage } from "../../hooks/useLanguage";

const KEY_STEP = 16;

interface SidebarResizerProps {
  /** The element that carries `--app-sidebar-w`. */
  layoutRef: RefObject<HTMLElement | null>;
  width: number;
  onResize: (width: number) => void;
}

/**
 * Drag handle on the sidebar's edge. A drag writes the CSS variable directly so
 * the page does not re-render on every pointer move; the width is saved on release.
 */
export function SidebarResizer({ layoutRef, width, onResize }: SidebarResizerProps) {
  const { t } = useLanguage();
  const drag = useRef<{ pointerId: number; startX: number; width: number } | null>(null);

  const show = (next: number) =>
    layoutRef.current?.style.setProperty("--app-sidebar-w", `${next}px`);

  useEffect(() => {
    const layout = layoutRef.current;
    return () => layout?.removeAttribute("data-sidebar-resizing");
  }, [layoutRef]);

  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    // Keep the drag from selecting text.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, startX: event.clientX, width };
    layoutRef.current?.setAttribute("data-sidebar-resizing", "");
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current.width = clampSidebarWidth(width + event.clientX - drag.current.startX);
    show(drag.current.width);
  };

  const finish = (event: PointerEvent<HTMLDivElement>, save: boolean) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    const next = drag.current.width;
    drag.current = null;
    layoutRef.current?.removeAttribute("data-sidebar-resizing");
    if (!save) show(width);
    else if (next !== width) onResize(next);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = {
      ArrowLeft: width - KEY_STEP,
      ArrowRight: width + KEY_STEP,
      Home: MIN_SIDEBAR_WIDTH,
      End: MAX_SIDEBAR_WIDTH,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onResize(next);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("nav.resizeSidebar")}
      aria-valuenow={width}
      aria-valuemin={MIN_SIDEBAR_WIDTH}
      aria-valuemax={MAX_SIDEBAR_WIDTH}
      title={t("nav.resizeSidebarHint")}
      tabIndex={0}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={(event) => finish(event, true)}
      onPointerCancel={(event) => finish(event, false)}
      onLostPointerCapture={(event) => finish(event, false)}
      onDoubleClick={() => onResize(DEFAULT_SIDEBAR_WIDTH)}
      onKeyDown={handleKeyDown}
      className="absolute inset-y-0 -right-1 w-2 cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:transition-colors hover:after:bg-accent/60 focus-visible:outline-none focus-visible:after:bg-accent in-data-[sidebar-resizing]:after:bg-accent pointer-coarse:-right-3 pointer-coarse:w-6"
    />
  );
}
