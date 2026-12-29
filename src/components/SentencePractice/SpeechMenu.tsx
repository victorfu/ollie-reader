import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { MoreHorizontal, type LucideIcon } from "lucide-react";
import { useLanguage } from "../../hooks/useLanguage";

interface SpeechMenuProps {
  /** The menu button, which takes focus back after an action elsewhere on the page. */
  triggerRef: RefObject<HTMLButtonElement | null>;
  children: (close: () => void) => ReactNode;
}

/** Occasional actions for the whole speech. Items stay mounted so closing never cancels their work. */
export function SpeechMenu({ triggerRef, children }: SpeechMenuProps) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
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
        aria-label={t("practice.speech.more")}
        title={t("practice.speech.more")}
        onClick={() => setOpen(value => !value)}
        className="btn btn-circle btn-ghost size-11 text-base-content/75"
      >
        <MoreHorizontal size={20} aria-hidden />
      </button>
      <div
        role="group"
        aria-label={t("practice.speech.more")}
        hidden={!open}
        className="absolute top-full right-0 z-50 mt-1 w-48 rounded-xl border border-border-hairline bg-base-100 p-1 shadow-floating"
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
