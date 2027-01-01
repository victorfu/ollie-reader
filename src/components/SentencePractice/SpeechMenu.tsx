import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { MoreHorizontal, type LucideIcon } from "lucide-react";

// Room for the longest menu; less than this below the button opens it upwards.
const MENU_SPACE = 320;
const MENU_WIDTH = 192;

interface SpeechMenuProps {
  label: string;
  icon?: LucideIcon;
  /** The menu button, which takes focus back after an action elsewhere on the page. */
  triggerRef: RefObject<HTMLButtonElement | null>;
  triggerClass?: string;
  /** Names the button beside its icon as well as in its tooltip. */
  showLabel?: boolean;
  busy?: boolean;
  onOpen?: () => void;
  children: (close: () => void) => ReactNode;
}

/** Occasional actions behind one button. Items stay mounted so closing never cancels their work. */
export function SpeechMenu({
  label, icon: Icon = MoreHorizontal, triggerRef, triggerClass = "btn btn-circle btn-ghost size-11 text-base-content/75",
  showLabel, busy, onOpen, children,
}: SpeechMenuProps) {
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const [fromLeft, setFromLeft] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  const close = () => setOpen(false);

  // Hand focus back before the browser drops it from a hidden item.
  useLayoutEffect(() => {
    if (!open && root.current?.contains(document.activeElement)) triggerRef.current?.focus();
  }, [open, triggerRef]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  return (
    <div ref={root} className="relative shrink-0"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault();
        close();
      }}>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect();
          setAbove(window.innerHeight - rect.bottom < MENU_SPACE && rect.top > MENU_SPACE);
          setFromLeft(rect.right < MENU_WIDTH);
          if (!open) onOpen?.();
          setOpen(!open);
        }}
        disabled={busy}
        className={triggerClass}
      >
        {busy ? <span className="loading loading-spinner loading-xs" aria-hidden /> : <Icon size={showLabel ? 16 : 20} aria-hidden />}
        {showLabel && label}
      </button>
      <div
        role="group"
        aria-label={label}
        hidden={!open}
        className={`absolute ${fromLeft ? "left-0" : "right-0"} z-50 w-48 rounded-xl border border-border-hairline bg-base-100 p-1 shadow-floating ${above ? "bottom-full mb-1" : "top-full mt-1"}`}
      >
        {children(close)}
      </div>
    </div>
  );
}

interface SpeechMenuItemProps {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  danger?: boolean;
}

export function SpeechMenuItem({ label, icon: Icon, onClick, disabled, busy, danger }: SpeechMenuItemProps) {
  return (
    <button
      type="button"
      aria-busy={busy}
      disabled={disabled || busy}
      onClick={onClick}
      className={`btn btn-ghost min-h-11 w-full justify-start gap-3 rounded-lg px-3 font-normal ${
        danger ? "text-error hover:bg-error/10" : ""
      }`}
    >
      {busy ? <span className="loading loading-spinner loading-xs" /> : <Icon size={18} aria-hidden />}
      {label}
    </button>
  );
}
